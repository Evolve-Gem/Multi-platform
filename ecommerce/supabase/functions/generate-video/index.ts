import { createClient } from 'npm:@supabase/supabase-js@2.45.0';

// CORS 响应头
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// =========================================================
// 类型定义
// =========================================================
interface GenerateRequest {
  recordId: string;
  productName: string;
  sellingPoints?: string;       // 产品卖点，选中型号后带入
  // 扁平化参数（与 API 文档对齐）
  imageUrls: string[];          // 图片 URL 数组，最多 5 个
  videoType: 'oral' | 'showcase';
  duration: number;             // 4-15 秒
  ratio: string;                // '9:16' | '1:1' | '16:9'
  scriptContent?: string;       // 口播稿（口播类必填）
  displayStyle?: string;        // 展示风格（展示类）
  sceneCategory?: string;       // 场景类型（口播类可选）
  sceneId?: string;             // 具体场景ID
  customPrompt?: string;        // 自定义完整提示词（折叠屏等专属流程）
  model?: string;               // 模型端点或标识
}

type SceneCategory = 'natural' | 'urban' | 'indoor' | 'exotic' | 'lifestyle';

interface SeedanceContentItem {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: { url: string };
  role?: string;
}

interface SeedanceCreateBody {
  model: string;
  content: SeedanceContentItem[];
  ratio: string;
  duration: number;
  generate_audio: boolean;
  watermark: boolean;
}

interface SeedanceTaskResponse {
  id: string;
  status: 'pending' | 'processing' | 'succeeded' | 'failed';
  // 查询接口：content 是对象 { video_url: string }
  content?: { video_url?: string };
  error?: { message?: string };
}

// =========================================================
// 提示词模板
// =========================================================

/**
 * 口播类模板
 * 使用 {产品名} 占位符，在 buildPrompt 中替换
 */
interface OralTemplate {
  id: string;
  category: SceneCategory;
  scene: string;
  script: string;
  videoShots: string;
  bgm: string;
}

const ORAL_TEMPLATES: OralTemplate[] = [
  // ===== 自然风光类（natural）===== //
  {
    id: '夜晚海边沙滩',
    category: 'natural',
    scene: `产品图片参考输入图片；人物：19岁网红美女，冷白皮。棕色长卷发（被风吹动，略显凌乱），白色宽松上衣，夜晚海边沙滩场景（背景、沙子，海浪轻拍，远山轮廓，昏暗暖调的环境光）给皮肤镀上一层清透的质感，带着"夜间随拍"的网感，既日常又有氛围感，手机拍摄风格，古早滤镜，做可爱表情，是一位女主播，长的像女明星，展示手中{产品名}，语速略快。`,
    script: `宝宝们，别再纠结新机还是二手机了，这台{产品名}几乎和新机一样，原屏原电池，整机状态优秀，价格也更实在，7天体验加1年服务承诺，不满意直接退！库存有限，想要的点击左下角，快来抢吧！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '云南洱海苍山',
    category: 'natural',
    scene: `产品图片参考输入图片；人物：穿着米色宽松针织衫，她站在美丽的洱海海边，背后是雄伟的苍山，在侧光的照耀下，从随机的角度拍摄，画面有着轻微的曝光过度，整体弥漫着独特的云南韵味，画质为最高等级，真实而又富有美感。电影级面光，光线追踪，冷白皮漫感质感的光滑皮肤，人物有最好的骨相，网感脸，网感妆，身材完美，莫兰迪配色，高颜值网红，INS风，幼态脸，19岁女生尖下巴，三庭五眼比例均衡，身材娇小，细腻陶瓷水嫩肌肤，偏冷白皮，随机的妆容，随机的饰品，随机的动作，侧光，发丝轻飘，凌乱，随机角度拍摄，总体有很多的不确定性，但又好看，风格甜美少女系，氛围慵懒俏皮，东方美女，黑长直，年轻娇小，发丝呈现出自然的蓬松感与垂坠感，长发散落于肩头两侧，几缕发丝拂面，冷白皮气质美女，纯欲风，皮肤白皙，偶像气质，fairskin，气质的江南美女子，有点甜美，皮肤美白透亮，表情可爱，甜美氛围，细腻笔触，独特韵味的美，构图优美，绝美角度拍摄。人物展示手中（背面朝向镜头）的{产品名}。`,
    script: `买二手{产品名}怕踩坑？跟我选准没错！全是原装无拆修的精品机，正规渠道可溯源，全款下单，价格更有优势，也更省心，还有一年质保和7天无理由，想要的别再错过了！现货不多，赶紧点击小黄车！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '秋日银杏大道',
    category: 'natural',
    scene: `产品图片参考输入图片；人物：19岁网红美女，冷白皮。栗色长直发，米色羊绒大衣，秋日银杏大道场景（金黄落叶铺满地面，阳光透过树叶洒下斑驳光影）给皮肤镀上一层温暖清透的质感，带着"秋日氛围感"的网感，手机拍摄风格，复古暖调滤镜，展示手中{产品名}，语速略快。`,
    script: `秋天到了，换装备的季节也来了！这台{产品名}成色九九新，价格只要新机的一半，原屏原电无拆修，支持官方验机，7天不满意直接退，还等什么？点左下角，限量抢购中！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
,
  {
    id: '海边日落',
    category: 'natural',
    scene: `产品图片参考输入图片；人物：19岁网红美女，冷白皮。黑色长直发，白色吊带裙，海边日落场景（橘红色夕阳洒在海面，金色余晖映在脸上，微风拂动发丝）给皮肤镀上一层温暖金橘色的质感，带着"日落氛围感"的高级网感，手机拍摄风格，电影感滤镜，展示手中{产品名}，语速略快。`,
    script: `家人们大家好，今天给大家分享这台{产品名}，真的太香了！成色九九新，原屏原电，价格比新机便宜一半还多，官方验机有保障，7天不满意直接退，想要的赶紧点左下角！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '雪景小木屋',
    category: 'natural',
    scene: `产品图片参考输入图片；人物：20岁网红美女，冷白皮。棕色微卷发，白色毛绒外套配红色围巾，雪景小木屋场景（白雪覆盖的木屋，壁炉暖光，窗外飘雪，温馨暖调）给皮肤镀上一层红润清透的质感，带着"冬日治愈"的网感，手机拍摄风格，暖调滤镜，展示手中{产品名}，语速略快。`,
    script: `家人们大家好，今天给大家分享这台{产品名}！，原屏原电池，价格比新机便宜太多了，支持官方验机，7天不满意直接退，现在下单还有惊喜，快来抢吧！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '星空露营',
    category: 'natural',
    scene: `产品图片参考输入图片；人物：19岁网红美女，冷白皮。高马尾，户外冲锋衣内搭白色T恤，星空露营场景（帐篷旁，篝火微光，头顶璀璨星空，远处山脉剪影）给皮肤镀上一层健康清透的质感，带着"户外冒险"的活力网感，手机拍摄风格，夜景增强滤镜，展示手中{产品名}，语速略快。`,
    script: `家人们大家好，今天给大家分享这台{产品名}，真的太值了！九九新成色，原屏原电，价格比新机便宜一半，官方渠道可溯源，7天不满意直接退，想要的点左下角，手慢无！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },

  // ===== 都市场景类（urban）===== //
  {
    id: '夜晚户外街道',
    category: 'urban',
    scene: `产品图片参考输入图片；人物：19岁网红美女，冷白皮。棕色短卷发（被风吹动，略显凌乱），黑色吊带上衣，夜晚户外街道场景（背景、马路、树木、昏暗的环境，路灯暖光）给皮肤镀上一层清透的质感，展示手中的{产品名}，语速略快。`,
    script: `预算有限还想冲苹果，看这台{产品名}直接圆梦，价格再次下调，一步到位，边角没有划痕磕碰，边框也保养的很不错，纯原正品，符合官方的标准，支持序列号核验，想要的尽快入手，早买早享受`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '城市天台日落',
    category: 'urban',
    scene: `产品图片参考输入图片；人物：20岁网红美女，冷白皮。高马尾，黑色 crop top 配高腰牛仔裤，城市天台日落场景（钢筋水泥建筑环绕，远处城市天际线，橘红色夕阳，微风）给皮肤镀上一层都市时尚的质感，带着"都市日落"的高级网感，手机拍摄风格，电影感滤镜，展示手中{产品名}，语速略快。`,
    script: `家人们大家好，今天给大家分享这台{产品名}，真的太划算了！九九新成色，原屏原电池，价格比新机便宜一半还多，支持官方验机，7天不满意直接退，想要的点左下角！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '霓虹街角',
    category: 'urban',
    scene: `产品图片参考输入图片；人物：19岁网红美女，冷白皮。齐刘海黑长直，黑色皮衣内搭白色T恤，霓虹街角场景（彩色霓虹灯招牌，雨后湿润的地面反光，赛博朋克氛围的城市角落）给皮肤镀上一层冷调清透的质感，带着"霓虹夜拍"的潮酷网感，手机拍摄风格，冷调滤镜，展示手中{产品名}，语速略快。`,
    script: `家人们大家好，今天给大家分享这台{产品名}，成色九九新，原屏原电无拆修，价格美丽到不敢相信，支持官方验机，7天不满意直接退，想要的赶紧点左下角，手慢无！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '机场候机厅',
    category: 'urban',
    scene: `产品图片参考输入图片；人物：21岁网红美女，冷白皮。低马尾，米色西装外套配白色衬衫，机场候机厅场景（落地玻璃窗外停机坪，现代感座椅，商务氛围，自然光）给皮肤镀上一层干练清透的质感，带着"商务差旅"的精英网感，手机拍摄风格，自然光滤镜，展示手中{产品名}，语速沉稳略快。`,
    script: `候机的时候给你们安利这台{产品名}，商务人士必备！九九新成色，原屏原电池，价格比新机便宜太多，支持官方验机，7天不满意直接退，出差路上也能安心下单，点左下角！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '工业风Loft工作室',
    category: 'urban',
    scene: `产品图片参考输入图片；人物：20岁网红美女，冷白皮。丸子头， oversize 灰色卫衣，工业风Loft工作室场景（裸露红砖墙，黑色金属管道，大落地窗，木质工作台，复古 Edison 灯泡）给皮肤镀上一层文艺清透的质感，带着"创意工作者"的文艺网感，手机拍摄风格，暖调滤镜，展示手中{产品名}，语速略快。`,
    script: `在我的工作室给你们拍个视频，这台{产品名}真的太适合创作者了！九九新成色，原屏原电，价格比新机便宜一半，支持官方验机，7天不满意直接退，想要的点左下角！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '手机门店',
    category: 'urban',
    scene: `产品图片参考输入图片；人物：19岁网红美女，冷白皮。半扎发，白色 polo 衫配黑色围裙（店员风格），手机门店场景（明亮整洁的柜台，背景陈列着多款产品，专业灯光）给皮肤镀上一层专业清透的质感，带着"专业导购"的亲切网感，手机拍摄风格，明亮滤镜，展示手中{产品名}，语速略快。`,
    script: `今天带你们看看这台{产品名}，门店同款品质，价格却只要一半！九九新成色，原屏原电池，支持官方验机，7天不满意直接退，想要的赶紧点左下角，库存有限！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },

  // ===== 室内氛围类（indoor）===== //
  {
    id: '韩式INS风客厅',
    category: 'indoor',
    scene: `产品图片参考输入图片；人物：19岁网红美女，冷白皮。羊毛卷发，米白色针织开衫配浅蓝牛仔裤，韩式INS风客厅场景（奶油色沙发，藤编茶几，绿植点缀，柔和的自然光从白色纱帘透入）给皮肤镀上一层温柔清透的质感，带着"居家好物分享"的温馨网感，手机拍摄风格，明亮柔和滤镜，展示手中{产品名}，语速轻快。`,
    script: `家人们大家好，今天给大家分享这台{产品名}，居家好物必须安排！九九新成色，原屏原电，价格比新机便宜太多，支持官方验机，7天不满意直接退，想要的点左下角，限量抢购中！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '日式榻榻米茶室',
    category: 'indoor',
    scene: `产品图片参考输入图片；人物：20岁网红美女，冷白皮。低盘发，浅灰色棉麻和服风上衣，日式榻榻米茶室场景（原木茶桌，茶具摆放整齐，竹帘半掩，柔和暖光，极简禅意氛围）给皮肤镀上一层宁静清透的质感，带着"慢生活好物"的雅致网感，手机拍摄风格，暖调柔和滤镜，展示手中{产品名}，语速舒缓略快。`,
    script: `家人们大家好，今天给大家分享这台{产品名}，品质真的没得说！九九新成色，原屏原电无拆修，价格比新机便宜一半，支持官方验机，7天不满意直接退，想要的点左下角！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '书店阅读角',
    category: 'indoor',
    scene: `产品图片参考输入图片；人物：19岁网红美女，冷白皮。黑框眼镜，棕色低马尾，白色衬衫配卡其色针织背心，书店阅读角场景（满墙书架，暖黄色阅读灯，皮质沙发，安静文艺氛围）给皮肤镀上一层知性清透的质感，带着"文艺青年"的书卷气网感，手机拍摄风格，暖调滤镜，展示手中{产品名}，语速沉稳略快。`,
    script: `在书店给你们安利这台{产品名}，文艺青年必备！九九新成色，原屏原电池，价格比新机便宜太多，支持官方验机，7天不满意直接退，想要的点左下角，手慢无！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '圣诞氛围客厅',
    category: 'indoor',
    scene: `产品图片参考输入图片；人物：20岁网红美女，冷白皮。红色贝雷帽，白色毛衣配红色格纹裙，圣诞氛围客厅场景（装饰着彩灯的圣诞树，壁炉暖光，礼物盒堆叠，毛绒地毯，温馨暖调）给皮肤镀上一层红润清透的质感，带着"节日限定"的温馨网感，手机拍摄风格，暖调滤镜，展示手中{产品名}，语速轻快活泼。`,
    script: `家人们大家好，今天给大家分享这台{产品名}，居家好物必须安排！，原屏原电，价格比新机便宜一半还多，支持官方验机，7天不满意直接退，节日送礼自用都超划算，点左下角抢购！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '热带雨林复古小屋',
    category: 'indoor',
    scene: `产品图片参考输入图片；人物女主播：18岁纯五官精致肤白貌美，身材高挑，漂亮，棕灰色披肩头发，发量多，发柔顺且长，主体是超高颜值美少女。长发，一字肩修身毛衣。背景是茂密的绿色雨林，可见黑色铁艺阶梯、木质结构小屋，悬挂着暖黄色吊灯，地面有复古陶罐、黑色stool；整体风格融合复古、小众时尚与自然野趣，配色以自然绿、复古拼接色、黑色为主，画面氛围静谧且富有个性，采用写实风格，细节丰富，光线自然柔和。慵懒感十足，全景镜头，画面宁静开阔，画面传递治愈感，自然色彩，清晰的纹理和质感，细节丰富。美女站着手拿着{产品名}，人像摄影半身近照。`,
    script: `家人们别划走！这台二手的{产品名}，爱回收价格只要一半！上市公司官方质保，原屏原电池、九九新成色，24期免息，还能先体验7天，不满意直接退！点进直播间，快来抢吧！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },

  // ===== 异域特色类（exotic）===== //
  {
    id: '古风庭院',
    category: 'exotic',
    scene: `产品图片参考输入图片；人物：20岁网红美女，冷白皮。黑色长发盘成古风发髻，插着玉簪，淡青色汉服襦裙，古风庭院场景（假山流水，亭台楼阁，红梅点缀，薄雾缭绕，古典雅致的东方美学）给皮肤镀上一层古典清透的质感，带着"国风美学"的雅致网感，手机拍摄风格，淡雅滤镜，展示手中{产品名}，语速温婉略快。`,
    script: `在古风庭院给你们拍个特别的视频，这台{产品名}古今皆宜！九九新成色，原屏原电，价格比新机便宜一半，支持官方验机，7天不满意直接退，想要的点左下角，限量发售！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '摩洛哥风庭院',
    category: 'exotic',
    scene: `产品图片参考输入图片；人物：19岁网红美女，冷白皮。黑色波浪卷发，白色刺绣长袍配金色饰品，摩洛哥风庭院场景（彩色马赛克瓷砖，拱门造型，棕榈树，蓝色水池，异域阳光）给皮肤镀上一层健康小麦色的清透质感，带着"异域风情"的神秘网感，手机拍摄风格，暖调饱和滤镜，展示手中{产品名}，语速略快。`,
    script: `带你们穿越到摩洛哥，这台{产品名}异域风情也超搭！九九新成色，原屏原电，价格比新机便宜太多，支持官方验机，7天不满意直接退，想要的点左下角，手慢无！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '热带植物园温室',
    category: 'exotic',
    scene: `产品图片参考输入图片；人物：20岁网红美女，冷白皮。高马尾，绿色吊带裙，热带植物园温室场景（巨型龟背竹，蕨类植物，玻璃屋顶透下的斑驳阳光，湿润的空气感）给皮肤镀上一层水润清透的质感，带着"热带雨林"的生机网感，手机拍摄风格，自然饱和滤镜，展示手中{产品名}，语速轻快。`,
    script: `家人们大家好，今天给大家分享这台{产品名}，活力满满！九九新成色，原屏原电，价格比新机便宜一半，支持官方验机，7天不满意直接退，想要的点左下角！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '复古唱片店',
    category: 'exotic',
    scene: `产品图片参考输入图片；人物：19岁网红美女，冷白皮。复古羊毛卷发，红色丝绒吊带裙配黑色皮夹克，复古唱片店场景（满墙黑胶唱片，复古海报，暖黄灯光，木质货架，怀旧氛围）给皮肤镀上一层复古暖调的质感，带着"复古文艺"的怀旧网感，手机拍摄风格，复古滤镜，展示手中{产品名}，语速略快。`,
    script: `家人们大家好，今天给大家分享这台{产品名}，经典永不过时！九九新成色，原屏原电，价格比新机便宜太多，支持官方验机，7天不满意直接退，想要的点左下角！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '赛博朋克霓虹巷',
    category: 'exotic',
    scene: `产品图片参考输入图片；人物：20岁网红美女，冷白皮。银灰色挑染短发，黑色机能风外套配荧光绿内搭，赛博朋克霓虹巷场景（紫色粉色蓝色霓虹灯管，雨夜湿滑的地面反光，未来感建筑，全息投影广告牌）给皮肤镀上一层冷调荧光质感，带着"未来科技"的酷炫网感，手机拍摄风格，赛博朋克滤镜，展示手中{产品名}，语速略快。`,
    script: `欢迎来到2077，这台{产品名}科技感拉满！九九新成色，原屏原电，价格比新机便宜一半，支持官方验机，7天不满意直接退，未来已来，点左下角抢购！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },

  // ===== 生活方式类（lifestyle）===== //
  {
    id: '露台咖啡厅',
    category: 'lifestyle',
    scene: `产品图片参考输入图片；人物：20岁网红美女，冷白皮。慵懒低马尾，米色亚麻衬衫，露台咖啡厅场景（户外藤编桌椅，绿植环绕，阳光斑驳，咖啡杯和杂志摆放，悠闲氛围）给皮肤镀上一层松弛清透的质感，带着"精致下午茶"的优雅网感，手机拍摄风格，明亮自然滤镜，展示手中{产品名}，语速舒缓略快。`,
    script: `家人们大家好，今天给大家分享这台{产品名}，精致生活必备！九九新成色，原屏原电，价格比新机便宜太多，支持官方验机，7天不满意直接退，想要的点左下角，限量抢购！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '法式浪漫阳台',
    category: 'lifestyle',
    scene: `产品图片参考输入图片；人物：19岁网红美女，冷白皮。法式刘海黑长发，白色露肩上衣配珍珠项链，法式浪漫阳台场景（铁艺栏杆，鲜花盆栽，白色纱帘飘动，远处巴黎式建筑屋顶，午后阳光）给皮肤镀上一层浪漫清透的质感，带着"法式浪漫"的优雅网感，手机拍摄风格，柔光滤镜，展示手中{产品名}，语速温婉略快。`,
    script: `家人们大家好，今天给大家分享这台{产品名}，颜值与实力并存！九九新成色，原屏原电，价格比新机便宜一半，支持官方验机，7天不满意直接退，想要的点左下角！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '艺术画廊',
    category: 'lifestyle',
    scene: `产品图片参考输入图片；人物：21岁网红美女，冷白皮。丸子头，黑色高领毛衣配银色耳环，艺术画廊场景（白色墙面挂满抽象画作，射灯打在作品上，极简空间设计，文艺高级感）给皮肤镀上一层艺术气质的质感，带着"艺术鉴赏"的高级网感，手机拍摄风格，冷调明亮滤镜，展示手中{产品名}，语速沉稳略快。`,
    script: `家人们大家好，今天给大家分享这台{产品名}，艺术品级别的品质！九九新成色，原屏原电，价格比新机便宜太多，支持官方验机，7天不满意直接退，想要的点左下角，手慢无！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
  {
    id: '健身房运动风',
    category: 'lifestyle',
    scene: `产品图片参考输入图片；人物：20岁网红美女，冷白皮。高马尾，黑色运动 bra 配灰色运动裤，健身房运动风场景（器械区背景，落地镜，自然光，活力运动氛围）给皮肤镀上一层健康运动感的质感，带着"活力健身"的元气网感，手机拍摄风格，明亮饱和滤镜，展示手中{产品名}，语速活力略快。`,
    script: `家人们大家好，今天给大家分享这台{产品名}，运动达人的新宠！九九新成色，原屏原电，价格比新机便宜一半，支持官方验机，7天不满意直接退，想要的点左下角，动起来！`,
    videoShots: `主播近景开场，语速稍快吸引注意\n主播中景展示产品，手持产品旋转\n特写产品细节（屏幕、边框、核心部件）\n主播近景收尾，指向性手势引导点击左下角`,
    bgm: `节奏轻快的电子音乐/轻商务风BGM\n音量低于人声20%`,
  },
];

/** 产品展示类：可选背景列表 */
const SHOWCASE_BACKGROUNDS = [
  // 原有背景
  '货架',
  'apple线下店',
  '科技博主桌面',
  '咖啡店',
  '户外场景',
  // 新增背景
  '办公室桌面',
  '会议室',
  '机场候机室',
  '餐厅餐桌',
  '酒吧吧台',
  '健身房',
  '极简白墙',
  '北欧风客厅',
  '工业风loft',
  '复古唱片店',
  '摄影棚',
];

/** 产品展示类：可选风格列表 */
const SHOWCASE_STYLES = [
  '苹果发布会风格',
  '森系小清新风格',
  '商业广告风格',
];

/**
 * 根据视频类型和用户参数构建最终提示词
 * - 口播类：从模板中按场景分类随机选取；有用户口播稿则替换默认口播，否则使用模板默认口播
 * - 展示类：随机选择背景和风格，根据风格生成对应提示词
 */
function buildPrompt(req: GenerateRequest): string {
  const { productName, sellingPoints, videoType, scriptContent, duration, sceneCategory, sceneId, customPrompt } = req;
  const sellingText = sellingPoints?.trim() ? `\n【产品卖点】${sellingPoints.trim()}` : '';

  // 自定义完整提示词（折叠屏等专属流程，直接使用，追加无字幕指令）
  if (customPrompt?.trim()) {
    return `${customPrompt.trim()}\n【要求】画面中不要出现任何字幕、文字叠加或水印。`;
  }

  if (videoType === 'oral') {
    let tpl;
    if (sceneId) {
      tpl = ORAL_TEMPLATES.find((t) => t.id === sceneId);
      if (!tpl) {
        throw new Error(`找不到对应场景模板: ${sceneId}`);
      }
    } else {
      // 否则按分类随机选择
      let candidates = ORAL_TEMPLATES;
      if (sceneCategory && sceneCategory !== 'all') {
        const filtered = ORAL_TEMPLATES.filter((t) => t.category === sceneCategory);
        if (filtered.length > 0) {
          candidates = filtered;
        }
      }
      tpl = candidates[Math.floor(Math.random() * candidates.length)];
    }
    // 使用用户口播稿（若有），否则使用模板默认口播稿
    const script = scriptContent?.trim()
      ? scriptContent.trim().replace(/\{产品名\}/g, productName)
      : tpl.script.replace(/\{产品名\}/g, productName);
    const scene = tpl.scene.replace(/\{产品名\}/g, productName);

    return `${scene}\n【口播】${script}${sellingText}\n【视频画面】\n${tpl.videoShots}\n【BGM风格】\n- ${tpl.bgm}\n【要求】画面中不要出现任何字幕、文字叠加或水印。`;
  }

  // 展示类：随机选择背景和风格
  const background = SHOWCASE_BACKGROUNDS[Math.floor(Math.random() * SHOWCASE_BACKGROUNDS.length)];
  const style = SHOWCASE_STYLES[Math.floor(Math.random() * SHOWCASE_STYLES.length)];

  let stylePrompt = '';
  if (style === '苹果发布会风格') {
    stylePrompt = '苹果发布会风格，4K超清画质，专业产品摄影，多角度展示，柔和光影，极简背景，突出产品质感，展示产品细节和使用场景，搭配轻快背景音乐，节奏明快，高级感强';
  } else if (style === '森系小清新风格') {
    stylePrompt = '森系小清新风格，自然光线，清新淡雅色调，温馨氛围，柔焦效果，自然元素点缀，文艺感，舒适惬意，搭配轻柔背景音乐，治愈系';
  } else {
    stylePrompt = '商业广告风格，专业灯光，高端质感，精致构图，品牌调性，视觉冲击力，产品卖点突出，搭配节奏感背景音乐，专业大气';
  }

  return `${productName}产品宣传片，${background}场景，${stylePrompt}。${sellingText}\n\n【要求】画面中不要出现任何字幕、文字叠加或水印。`;
}

// =========================================================
// Seedance API 调用
// =========================================================
const SEEDANCE_API_BASE = 'https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks';
const DEFAULT_SEEDANCE_MODEL = 'doubao-seedance-2-0-260128';

const MODEL_MAPPING: Record<string, string> = {
  'doubao-seedance-2-0-260128': 'doubao-seedance-2-0-260128',
  'doubao-seedance-2-0-fast-260128': 'doubao-seedance-2-0-fast-260128',
  'doubao-seedance-2-0-mini-260615': 'doubao-seedance-2-0-mini-260615',
  'seedance2.0': 'doubao-seedance-2-0-260128',
  'seedance2.0fast': 'doubao-seedance-2-0-fast-260128',
  'seedance2.0mini': 'doubao-seedance-2-0-mini-260615',
};

function resolveModel(inputModel?: string): string {
  if (!inputModel) return DEFAULT_SEEDANCE_MODEL;
  return MODEL_MAPPING[inputModel.trim()] || inputModel.trim();
}

/**
 * 创建视频生成任务
 */
async function createSeedanceTask(
  apiKey: string,
  req: GenerateRequest
): Promise<string> {
  const prompt = buildPrompt(req);

  const content: SeedanceContentItem[] = [{ type: 'text', text: prompt }];

  // 添加参考图片（最多5张）
  for (const url of req.imageUrls.slice(0, 5)) {
    content.push({
      type: 'image_url',
      image_url: { url },
      role: 'reference_image',
    });
  }

  const targetModel = resolveModel(req.model);

  const body: SeedanceCreateBody = {
    model: targetModel,
    content,
    ratio: req.ratio,
    duration: req.duration,
    generate_audio: true,
    watermark: false,
  };

  console.log('[generate-video] 创建任务，模型：', targetModel, '提示词：', prompt);
  console.log('[generate-video] 请求体：', JSON.stringify(body));

  const response = await fetch(SEEDANCE_API_BASE, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errText = await response.text();
    console.error(`[generate-video] 创建任务 HTTP ${response.status}，响应体：`, errText);
    throw new Error(`Seedance 创建任务失败 (${response.status}): ${errText}`);
  }

  const data: SeedanceTaskResponse = await response.json();
  console.log('[generate-video] 创建任务响应：', JSON.stringify(data));
  if (!data.id) {
    throw new Error(`Seedance 响应缺少任务 ID: ${JSON.stringify(data)}`);
  }

  console.log('[generate-video] 任务创建成功，task_id:', data.id);
  return data.id;
}

// =========================================================
// 主处理函数
// =========================================================
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const apiKey = Deno.env.get('SEEDANCE_API_KEY');
  if (!apiKey) {
    return new Response(
      JSON.stringify({ error: 'SEEDANCE_API_KEY 未配置' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  let body: GenerateRequest;
  try {
    body = await req.json();
  } catch {
    return new Response(
      JSON.stringify({ error: '请求体解析失败' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const { recordId } = body;
  if (!recordId) {
    return new Response(
      JSON.stringify({ error: '缺少 recordId 参数' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  try {
    // 1. 创建 Seedance 任务
    const taskId = await createSeedanceTask(apiKey, body);

    // 2. 将 task_id 写入数据库，状态置为 processing，立即返回
    //    后续由 poll-video-tasks 定时任务轮询 Seedance 并转存视频，
    //    即使前端断开也不会产生孤儿记录。
    const { error: updateErr } = await supabase
      .from('video_records')
      .update({ task_id: taskId, status: 'processing', updated_at: new Date().toISOString() })
      .eq('id', recordId);

    if (updateErr) {
      console.error('[generate-video] 写入 task_id 失败：', updateErr.message);
    }

    console.log('[generate-video] 任务已创建并返回，task_id:', taskId);

    return new Response(
      JSON.stringify({ success: true, taskId }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    console.error('[generate-video] 错误：', message);

    // 更新数据库为失败状态
    await supabase
      .from('video_records')
      .update({ status: 'failed', error_message: message })
      .eq('id', recordId);

    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
