/**
 * Trang Sky Rally — งานวันเด็ก ท่าอากาศยานตรัง
 * ศูนย์รวมค่าคงที่ทั้งหมด: แบบจรวด 6 รุ่น (ตามแบบแปลน), 4 ฉาก Biome, คะแนน, คิวแข่ง, การเชื่อมต่อ
 */

export const CONFIG = {
  event: {
    title: 'เทศกาลวันเด็ก ท่าอากาศยานตรัง',
    subtitle: 'TRANG SKY RALLY',
    mobileSubtitle: 'พับ & ปาจรวดกระดาษ 3D',
    year: '2026',
    airportName: 'ท่าอากาศยานตรัง (Trang Airport)',
    footerCredit: 'จัดโดย ท่าอากาศยานตรัง • สุขสันต์วันเด็กแห่งชาติ',
    playUrlOverride: '',
  },

  transport: {
    mode: 'auto', // 'auto' (บน Vercel/โดเมนจริงใช้ firebase อัตโนมัติ, บน localhost/LAN ใช้ local ออฟไลน์) | 'local' | 'firebase'
    channelName: 'paper-plane-trang-adventure-v3',
    storageKey: 'paper_plane_trang_adv_msg_v3',
    heartbeatIntervalMs: 2500,
    firebaseHeartbeatIntervalMs: 15000,
    connectionTimeoutMs: 8000,
    laneRetryMs: 220,
    // ตัดการเชื่อมต่ออัตโนมัติฝั่งมือถือเพื่อคืนโควต้า 100 เครื่องพร้อมกันของ Firebase
    backgroundDisconnectMs: 5000, // สลับแอป/พักหน้าจอเกิน 5 วิ -> ตัดทันที (ยกเว้นตอนกำลังแข่ง/รอคิว)
    idleDisconnectMs: 150000,     // เปิดค้างไม่แตะจอเกิน 2.5 นาที -> ตัดอัตโนมัติ (แตะจอใหม่ต่อให้ทันที)
    firebase: {
      apiKey: 'AIzaSyB60ksUx7SeQbMpu19pAIGy2vDt_kKWEHY',
      authDomain: 'trang-sky-rally.firebaseapp.com',
      databaseURL: 'https://trang-sky-rally-default-rtdb.asia-southeast1.firebasedatabase.app',
      projectId: 'trang-sky-rally',
      storageBucket: 'trang-sky-rally.firebasestorage.app',
      messagingSenderId: '271803839143',
      appId: '1:271803839143:web:ad8fb53675833f39c56182',
      measurementId: 'G-D19W46YHHX',
      roomId: 'trang-kids-day-v3',
    },
  },

  gameplay: {
    maxActivePlanes: 10,
    joinDurationSec: 15,
    takeoffCountdownSec: 3,
    raceDurationSec: 56,
    summaryDurationSec: 5,
    laneChangeSec: 0.22,
    leaderboardSize: 5,
    leaderboardStorageKey: 'trang_rally_top_v10',
    personalBestStorageKey: 'trang_rally_best_v10',
    ringPoints: 100,
    boostPoints: 75,
    hitPenalty: 50,
    pilots: [
      { color: '#ff6478', name: 'แดง', fill: '#b81c46' },
      { color: '#50caff', name: 'ฟ้า', fill: '#0365ba' },
      { color: '#52e6ac', name: 'เขียว', fill: '#007c64' },
      { color: '#ffce4c', name: 'เหลือง', fill: '#ac5600' },
      { color: '#ff8c42', name: 'ส้ม', fill: '#b34500' },
      { color: '#c084fc', name: 'ม่วง', fill: '#6b21a8' },
      { color: '#f472b6', name: 'ชมพู', fill: '#9d174d' },
      { color: '#2dd4bf', name: 'มิ้นท์', fill: '#0f766e' },
      { color: '#a3e635', name: 'มะนาว', fill: '#3f6212' },
      { color: '#93c5fd', name: 'คราม', fill: '#1d4ed8' },
    ],
  },

  player: {
    maxNameLength: 12,
    fallbackName: 'นักบินน้อย',
    profanityList: [
      'ควย', 'เย็ด', 'หี', 'แตด', 'ส้นตีน', 'เหี้ย', 'สัตว์', 'สัส', 'เชี่ย',
      'มึง', 'กู', 'ดอกทอง', 'กะหรี่', 'แม่ง', 'พ่อง', 'แม่มึง', 'พ่อมึง',
      'ระยำ', 'จัญไร', 'ชาติหมา', 'ไอ้บ้า', 'อีดอก', 'อีเหี้ย', 'ไอ้เหี้ย',
      'fuck', 'shit', 'bitch', 'asshole', 'dick', 'pussy', 'cunt', 'bastard',
      'whore', 'slut', 'nigger', 'faggot', 'porn', 'sex',
    ],
  },

  // แบบเครื่องบินกระดาษ 6 รุ่น ตามภาพแบบแปลนจริงทุกแบบ
  planeModels: [
    {
      id: 'glider-hawk',
      name: 'เหยี่ยวร่อนไกล',
      enName: 'SKY HAWK GLIDER',
      badge: 'ร่อนนิ่ง',
      tagline: 'หัวป้าน ปีกกว้าง ปลายปีกกระดก',
      icon: '🦅',
    },
    {
      id: 'canard-viper',
      name: 'ไวเปอร์ปีกหน้า',
      enName: 'CANARD VIPER',
      badge: 'สมดุล',
      tagline: 'จมูกแหลม มีปีกเล็กคู่หน้า',
      icon: '⚡',
    },
    {
      id: 'twin-tail-falcon',
      name: 'ฟอลคอนหางคู่',
      enName: 'TWIN-TAIL FALCON',
      badge: 'เจ็ตขับไล่',
      tagline: 'ปีกทรงเจ็ตกับหางเสือคู่',
      icon: '✈️',
    },
    {
      id: 'supersonic-dart',
      name: 'ลูกศรซูเปอร์โซนิก',
      enName: 'SUPERSONIC DART',
      badge: 'ทรงลูกศร',
      tagline: 'ลำตัวเพรียวยาวเหมือนลูกศร',
      icon: '🚀',
    },
    {
      id: 'stealth-bomber',
      name: 'สเตลท์ปีกเพชร',
      enName: 'STEALTH DELTA',
      badge: 'ทรงคลาสสิก',
      tagline: 'ปีกสามเหลี่ยมพับเป็นเหลี่ยมเพชร',
      icon: '🛡️',
    },
    {
      id: 'sky-biplane',
      name: 'ไบเพลนปีกสองชั้น',
      enName: 'ORIGAMI BIPLANE',
      badge: 'รุ่นพิเศษ',
      tagline: 'ปีกคู่ซ้อนกันพร้อมเสาค้ำ',
      icon: '👑',
    },
  ],

  // 4 ฉากในหนึ่งรอบ เปลี่ยนบรรยากาศทุก 14 วินาทีของเส้นทาง
  biomes: [
    {
      id: 'canyon',
      name: 'หุบเขาหินแดง',
      enName: 'RED ROCK CANYON',
      emoji: '🏜️',
      skyTop: '#116EE0',
      skyMid: '#5BBBF7',
      skyHorizon: '#FFD7A3',
      fogColor: '#EAB884',
      fogDensity: 0.0031,
      sunColor: '#FFF3CC',
      sunIntensity: 2.45,
      hemiSky: '#8AD4FF',
      hemiGround: '#B55E2B',
      ambient: '#FFE0B5',
      groundColor: '#D99E52',
      cliffColor: '#B54F2A',
      accentColor: '#3FE096',
    },
    {
      id: 'domino',
      name: 'เมืองโดมิโน่ยักษ์',
      enName: 'GIANT DOMINO ROOM',
      emoji: '🎲',
      skyTop: '#2479E0',
      skyMid: '#76C1FF',
      skyHorizon: '#FFF0D6',
      fogColor: '#E8D9C3',
      fogDensity: 0.0029,
      sunColor: '#FFF8E8',
      sunIntensity: 2.25,
      hemiSky: '#C4E7FF',
      hemiGround: '#A98463',
      ambient: '#FFF2DC',
      groundColor: '#E5CFAF',
      cliffColor: '#F5F1E8',
      accentColor: '#FFCB3B',
    },
    {
      id: 'winter',
      name: 'หุบเขาหิมะแสงอาทิตย์',
      enName: 'WINTER PINE VALLEY',
      emoji: '❄️',
      skyTop: '#0A6494',
      skyMid: '#43BDD6',
      skyHorizon: '#FFF1C7',
      fogColor: '#76C2D4',
      fogDensity: 0.0032,
      sunColor: '#FFF3C4',
      sunIntensity: 2.55,
      hemiSky: '#98F2FF',
      hemiGround: '#1B4485',
      ambient: '#B7E8FF',
      groundColor: '#295CA8',
      cliffColor: '#193C78',
      accentColor: '#26F7C5',
    },
    {
      id: 'twilight',
      name: 'ค่ำคืนดาวตกแฟนตาซี',
      enName: 'STARRY MYSTIC NIGHT',
      emoji: '🌌',
      skyTop: '#070824',
      skyMid: '#321259',
      skyHorizon: '#C42E82',
      fogColor: '#3B175B',
      fogDensity: 0.0036,
      sunColor: '#FF86CC',
      sunIntensity: 1.65,
      hemiSky: '#8D5CFF',
      hemiGround: '#1B1033',
      ambient: '#7B4EB8',
      groundColor: '#241845',
      cliffColor: '#150F2B',
      accentColor: '#FFB82E',
    },
  ],

  // สีกระดาษ 8 สี (เริ่มด้วยสีขาวโอริกามิคลาสสิก + 7 สีสดใส)
  planeColors: [
    { id: 'white',  name: 'ขาวโอริกามิ', primary: '#F8FAFC', secondary: '#CBD5E1', wingLight: '#FFFFFF', ribbon: '#38BDF8', text: '#0F172A' },
    { id: 'red',    name: 'แดงจรวด',     primary: '#FF4D5A', secondary: '#C82333', wingLight: '#FF8A93', ribbon: '#FF4D5A', text: '#FFFFFF' },
    { id: 'blue',   name: 'ฟ้าสกาย',     primary: '#2B8CFF', secondary: '#155BC2', wingLight: '#7CC0FF', ribbon: '#2B8CFF', text: '#FFFFFF' },
    { id: 'yellow', name: 'เหลืองซันนี่',  primary: '#FFC928', secondary: '#D99600', wingLight: '#FFE588', ribbon: '#F59E0B', text: '#3A2500' },
    { id: 'green',  name: 'เขียวมรกต',   primary: '#22D37A', secondary: '#129955', wingLight: '#7AF2B4', ribbon: '#10B981', text: '#FFFFFF' },
    { id: 'pink',   name: 'ชมพูแคนดี้',  primary: '#FF5CAD', secondary: '#CC2F80', wingLight: '#FFA6D4', ribbon: '#EC4899', text: '#FFFFFF' },
    { id: 'orange', name: 'ส้มเทอร์โบ',  primary: '#FF8024', secondary: '#CC5500', wingLight: '#FFB67A', ribbon: '#F97316', text: '#FFFFFF' },
    { id: 'purple', name: 'ม่วงกาแล็กซี', primary: '#8B5CF6', secondary: '#6234CC', wingLight: '#C0A6FF', ribbon: '#8B5CF6', text: '#FFFFFF' },
  ],

  // ลวดลายสำเร็จรูปสำหรับตกแต่งจรวด
  planePatterns: [
    { id: 'solid',     name: 'สีล้วน',     icon: '📄' },
    { id: 'stripes',   name: 'แถบซิ่ง',     icon: '🏎️' },
    { id: 'lightning', name: 'สายฟ้า',     icon: '⚡' },
    { id: 'stars',     name: 'ดวงดาว',     icon: '✨' },
    { id: 'rainbow',   name: 'สายรุ้ง',    icon: '🌈' },
    { id: 'dots',      name: 'ลายจุด',     icon: '🎈' },
  ],

  // สติกเกอร์ติดปีก
  stickers: [
    { id: 'star',    name: 'ดาวนำโชค', icon: '⭐' },
    { id: 'bolt',    name: 'สายฟ้า',   icon: '⚡' },
    { id: 'fire',    name: 'ไฟแรง',    icon: '🔥' },
    { id: 'rocket',  name: 'จรวด',     icon: '🚀' },
    { id: 'heart',   name: 'หัวใจ',    icon: '❤️' },
    { id: 'crown',   name: 'มงกุฎ',    icon: '👑' },
    { id: 'rainbow', name: 'สายรุ้ง',  icon: '🌈' },
    { id: 'smile',   name: 'ยิ้มสดใส', icon: '😊' },
  ],

  // สีพู่กันระบายลายบนจรวด 3D
  paintColors: [
    '#FF3B5C',
    '#FF8C1A',
    '#FFD426',
    '#22C55E',
    '#1E88FF',
    '#9B51E0',
    '#FFFFFF',
    '#153152',
  ],

  // Swipe gesture strength only affects the launch animation. All pilots race at the same speed.
  physics: {
    minPower: 0.48,
    maxPower: 1.0,
    minLaunchAngleDeg: 18,
    maxLaunchAngleDeg: 48,
    defaultLaunchAngleDeg: 30,
  },

  theme: {
    buntingColors: ['#FF4D5A', '#FFC928', '#2ED173', '#2B8CFF', '#FF66B3', '#FF8429'],
  },

  demoPilots: [
    'น้องภูมิ', 'น้องออม', 'น้องต้นกล้า', 'น้องมะลิ',
    'น้องปันปัน', 'น้องข้าวปั้น', 'น้องมิ้นท์', 'น้องนาวา',
  ],
};

export function getPlaneModel(modelId) {
  return CONFIG.planeModels.find((m) => m.id === modelId) || CONFIG.planeModels[0];
}

export function getPlaneColor(colorId) {
  return CONFIG.planeColors.find((c) => c.id === colorId) || CONFIG.planeColors[0];
}

export function getSticker(stickerId) {
  return CONFIG.stickers.find((s) => s.id === stickerId) || CONFIG.stickers[0];
}


