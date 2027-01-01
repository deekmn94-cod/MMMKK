const express = require('express'), multer = require('multer');
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const FILES = path.join(DATA, 'files'), DB = path.join(DATA, 'db.json');
const MAX_MB = Number(process.env.MAX_MB || 100);
const MAX_TOTAL_MB = Number(process.env.MAX_TOTAL_MB || 5000);
const ADMIN_KEY = process.env.ADMIN_KEY || '';
fs.mkdirSync(FILES, { recursive: true });
let db = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB)) : [];
const save = () => { fs.writeFileSync(DB + '.tmp', JSON.stringify(db)); fs.renameSync(DB + '.tmp', DB); };

// ตรวจชนิดไฟล์จากเนื้อไฟล์จริง ไม่เชื่อชื่อไฟล์
function detect(file) {
  const b = Buffer.alloc(12), fd = fs.openSync(file, 'r');
  fs.readSync(fd, b, 0, 12, 0); fs.closeSync(fd);
  const s = b.toString('latin1');
  if (s.startsWith('\xff\xd8\xff')) return 'jpg';
  if (s.startsWith('\x89PNG')) return 'png';
  if (s.startsWith('GIF8')) return 'gif';
  if (s.startsWith('RIFF') && s.slice(8) === 'WEBP') return 'webp';
  if (s.slice(4, 8) === 'ftyp') {
    const brand = s.slice(8);
    if (/avif|avis/.test(brand)) return 'avif';
    if (/heic|heix|mif1/.test(brand)) return null;
    return brand === 'qt  ' ? 'mov' : 'mp4';
  }
  if (s.startsWith('\x1a\x45\xdf\xa3')) return 'webm';
  return null;
}

const app = express();
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));
app.use((req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); next(); });

// ลิงก์ไฟล์: ให้เว็บอื่นดึงไปใช้ได้ (CORS) และรองรับการเลื่อนวิดีโอ
app.use('/f', express.static(FILES, { maxAge: '1d', setHeaders: res => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
} }));
app.use(express.static(path.join(__dirname, 'public')));

const hits = new Map();
setInterval(() => hits.clear(), 3600e3).unref();
function limit(req, res, next) {
  const n = (hits.get(req.ip) || 0) + 1; hits.set(req.ip, n);
  n > 30 ? res.status(429).json({ error: 'อัปโหลดถี่เกินไป ลองใหม่ในอีก 1 ชั่วโมง' }) : next();
}
const upload = multer({ dest: path.join(DATA, 'tmp'), limits: { fileSize: MAX_MB * 1024 * 1024, files: 1 } }).single('file');

app.post('/api/upload', limit, (req, res) => upload(req, res, err => {
  if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `ไฟล์ใหญ่เกิน ${MAX_MB} MB` : 'อัปโหลดไม่สำเร็จ' });
  const f = req.file;
  if (!f) return res.status(400).json({ error: 'ไม่พบไฟล์' });
  const ext = detect(f.path);
  const full = db.reduce((t, x) => t + x.size, f.size) > MAX_TOTAL_MB * 1024 * 1024;
  if (!ext || full) {
    fs.unlinkSync(f.path);
    return res.status(400).json({ error: full ? 'พื้นที่เก็บไฟล์เต็ม' : 'รองรับเฉพาะ JPG PNG GIF WEBP AVIF MP4 MOV WEBM' });
  }
  const id = crypto.randomBytes(8).toString('hex');
  fs.renameSync(f.path, path.join(FILES, `${id}.${ext}`));
  const item = { id, url: `/f/${id}.${ext}`, type: ['mp4','mov','webm'].includes(ext) ? 'video' : 'image',
    name: Buffer.from(f.originalname, 'latin1').toString('utf8').slice(0, 120), size: f.size, at: Date.now() };
  db.unshift(item); save();
  res.json(item);
}));

app.get('/api/files', (req, res) => res.json(db.slice(0, 200)));

app.delete('/api/files/:id', limit, (req, res) => {
  const a = Buffer.from(req.get('x-admin-key') || ''), k = Buffer.from(ADMIN_KEY);
  if (!ADMIN_KEY || a.length !== k.length || !crypto.timingSafeEqual(a, k)) return res.status(403).json({ error: 'รหัสผู้ดูแลไม่ถูกต้อง' });
  const i = db.findIndex(x => x.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'ไม่พบไฟล์' });
  fs.rmSync(path.join(FILES, path.basename(db[i].url)), { force: true });
  db.splice(i, 1); save();
  res.json({ ok: true });
});

app.listen(PORT, () => console.log(`เปิดที่ http://localhost:${PORT}`));
