/**
 * 工作区媒体上云：视频进 video-outputs + video_records；
 * 图片同样进 Storage，供对话 Markdown / 产出区展示（对齐 Skill「发给用户」）。
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, relative, resolve } from 'node:path';

function toBrowserStorageUrl(url, publicBase) {
  const base = (publicBase || '').replace(/\/$/, '');
  if (!url) return url;
  if (!base) {
    return url
      .replace(/^https?:\/\/kong:8000/, 'http://127.0.0.1:54321')
      .replace(/^https?:\/\/api-gw:8000/, 'http://127.0.0.1:54321');
  }
  try {
    const u = new URL(url);
    const internal =
      /^(kong|api-gw|rest|localhost|127\.0\.0\.1)$/i.test(u.hostname)
      || u.hostname.endsWith('.supabase_network')
      || u.hostname.endsWith('.internal');
    if (internal) return `${base}${u.pathname}${u.search}`;
  } catch { /* ignore */ }
  return url;
}

function walkByExt(dir, re) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) out.push(...walkByExt(p, re));
    else if (re.test(name)) out.push(p);
  }
  return out;
}

function contentTypeFor(ext) {
  const e = (ext || '').toLowerCase();
  if (e === 'webm') return 'video/webm';
  if (e === 'mp4') return 'video/mp4';
  if (e === 'png') return 'image/png';
  if (e === 'webp') return 'image/webp';
  if (e === 'gif') return 'image/gif';
  if (e === 'jpg' || e === 'jpeg') return 'image/jpeg';
  return 'application/octet-stream';
}

function kindFor(ext) {
  const e = (ext || '').toLowerCase();
  if (e === 'mp4' || e === 'webm') return 'video';
  if (/^(png|jpe?g|webp|gif)$/.test(e)) return 'image';
  return 'file';
}

/**
 * 上传指定工作区相对路径（Skill 交付用）。
 * @returns {{ items: Array<object>, markdown: string, deliverables: Array<object> }}
 */
export async function publishWorkspaceFiles({
  supabase,
  workspace,
  session,
  job,
  publicBase,
  relativePaths = [],
  prevDeliverables = null,
}) {
  const root = resolve(workspace);
  const prev = Array.isArray(prevDeliverables)
    ? [...prevDeliverables]
    : (Array.isArray(session.agent_state?.deliverables) ? [...session.agent_state.deliverables] : []);
  const byLocal = new Map(prev.map((d) => [d.local_path, d]));
  const items = [];

  for (const raw of relativePaths) {
    const rel = String(raw || '').replace(/^\/+/, '').split('\\').join('/');
    if (!rel || rel.includes('..')) continue;
    const filePath = resolve(root, rel);
    if (!(filePath === root || filePath.startsWith(root + '/'))) continue;
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      console.error('[publish-outputs] missing', rel);
      continue;
    }

    const localPath = relative(root, filePath).split('\\').join('/');
    const cached = byLocal.get(localPath);
    if (cached?.url) {
      items.push(cached);
      continue;
    }

    const ext = (extname(filePath).slice(1) || '').toLowerCase();
    const kind = kindFor(ext);
    const contentType = contentTypeFor(ext);
    // Storage key 只用 ASCII（中文文件名会 Invalid key）
    const digest = createHash('sha1').update(localPath).digest('hex').slice(0, 20);
    const storagePath = `jimeng/${session.id}/${digest}.${ext || 'bin'}`;
    // 图走 image-outputs，视频走 video-outputs（桶 MIME 限制）
    const bucket = kind === 'image' ? 'image-outputs' : 'video-outputs';

    let buf;
    try {
      buf = readFileSync(filePath);
    } catch (e) {
      console.error('[publish-outputs] read fail', filePath, e);
      continue;
    }

    const { error: upErr } = await supabase.storage
      .from(bucket)
      .upload(storagePath, buf, { contentType, upsert: true });
    if (upErr) {
      console.error('[publish-outputs] upload fail', bucket, storagePath, upErr.message);
      continue;
    }

    const { data: pub } = supabase.storage.from(bucket).getPublicUrl(storagePath);
    const url = toBrowserStorageUrl(pub?.publicUrl || '', publicBase);
    if (!url) continue;

    const fileName = basename(filePath);
    let recordId = null;
    if (kind === 'video') {
      const titleBase = (session.title || fileName || '成片').slice(0, 60);
      const { data: rec, error: recErr } = await supabase
        .from('video_records')
        .insert({
          user_id: job.user_id,
          product_name: `即梦·${titleBase}`,
          product_images: [],
          video_type: 'showcase',
          duration: 60,
          aspect_ratio: '9:16',
          status: 'completed',
          video_url: url,
          config: {
            source: 'jimeng',
            jimeng: {
              session_id: session.id,
              job_id: job.id,
              local_path: localPath,
            },
          },
        })
        .select('id')
        .maybeSingle();
      if (recErr) console.error('[publish-outputs] video_records', recErr.message);
      recordId = rec?.id || null;
    }

    const item = {
      local_path: localPath,
      name: fileName,
      url,
      kind,
      record_id: recordId,
      uploaded_at: new Date().toISOString(),
    };
    byLocal.set(localPath, item);
    prev.push(item);
    items.push(item);
    console.log(`[publish-outputs] ${localPath} → ${url}`);
  }

  const markdown = items
    .map((d) => {
      if (d.kind === 'image') return `![${d.name}](${d.url})`;
      return `[${d.name}](${d.url})`;
    })
    .join('\n\n');

  return { items, markdown, deliverables: [...byLocal.values()] };
}

/**
 * 扫 out/ 下视频并上云（回合结束兜底）。
 */
export async function publishWorkspaceVideos({
  supabase,
  workspace,
  session,
  job,
  publicBase,
}) {
  const outDir = join(workspace, 'out');
  const files = walkByExt(outDir, /\.(mp4|webm)$/i);
  const relativePaths = files.map((p) => relative(workspace, p).split('\\').join('/'));
  const published = await publishWorkspaceFiles({
    supabase,
    workspace,
    session,
    job,
    publicBase,
    relativePaths,
  });
  const newly = published.items.filter((d) => {
    const prev = session.agent_state?.deliverables || [];
    return !prev.some((x) => x.local_path === d.local_path);
  });
  return { deliverables: published.deliverables, newly };
}
