const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOADS = path.join(DATA, 'uploads');
const DB = path.join(DATA, 'files.json');
fs.mkdirSync(UPLOADS, { recursive: true });

// อนุญาตเฉพาะรูปและวิดีโอ (ไม่รับ SVG เพราะฝังสคริปต์ได้)
const TYPES = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp',
  'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov'
};

const load = () => { try { return JSON.parse(fs.readFileSync(DB, 'utf8')); } catch { return []; } };
const save = list => fs.writeFileSync(DB, JSON.stringify(list));

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS,
    filename: (req, file, cb) => cb(null, crypto.randomBytes(8).toString('hex') + TYPES[file.mimetype])
  }),
  limits: { fileSize: 100 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) =>
    TYPES[file.mimetype] ? cb(null, true) : cb(new Error('รับเฉพาะรูปภาพและวิดีโอ'))
});

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.use('/files', express.static(UPLOADS, {
  setHeaders: res => res.set('X-Content-Type-Options', 'nosniff')
}));

app.get('/api/files', (req, res) => res.json(load()));

app.post('/api/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'ไม่พบไฟล์' });
  const item = {
    id: req.file.filename,
    url: '/files/' + req.file.filename,
    name: Buffer.from(req.file.originalname, 'latin1').toString('utf8'),
    type: req.file.mimetype.startsWith('video/') ? 'video' : 'image'
  };
  save([item, ...load()]);
  res.json(item);
});

app.delete('/api/files/:id', (req, res) => {
  if (!ADMIN_KEY || req.get('x-admin-key') !== ADMIN_KEY)
    return res.status(403).json({ error: 'รหัสผู้ดูแลไม่ถูกต้อง' });
  const list = load();
  const item = list.find(f => f.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'ไม่พบไฟล์' });
  fs.rmSync(path.join(UPLOADS, item.id), { force: true });
  save(list.filter(f => f !== item));
  res.json({ ok: true });
});

app.use((err, req, res, next) => {
  console.error(err);
  const tooBig = err.code === 'LIMIT_FILE_SIZE';
  res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'ไฟล์ใหญ่เกิน 100 MB' : err.message });
});

app.listen(PORT, '0.0.0.0', () => console.log('running on port ' + PORT));
