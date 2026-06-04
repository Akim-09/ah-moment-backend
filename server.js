const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');

const app = express();
const PORT = process.env.PORT || 3000;

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4', 'application/pdf', 'text/plain'];
const MAX_FILE_SIZE = 100 * 1024 * 1024;

const sessions = new Map();

const USERS_PATH = path.join(__dirname, 'users.json');
const DATA_PATH = path.join(__dirname, 'data.json');

function readUsers() {
  if (!fs.existsSync(USERS_PATH)) return [];
  try { return JSON.parse(fs.readFileSync(USERS_PATH, 'utf-8')); }
  catch { return []; }
}

function writeUsers(data) {
  fs.writeFileSync(USERS_PATH, JSON.stringify(data, null, 2));
}

function readData() {
  if (!fs.existsSync(DATA_PATH)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf-8'));
    data.forEach(m => {
      if (!m.sharedWith) m.sharedWith = [];
      if (!m.comments) m.comments = [];
      if (!m.favoritedBy) m.favoritedBy = [];
    });
    return data;
  }
  catch { return []; }
}

function writeData(data) {
  fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2));
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const verify = crypto.scryptSync(password, salt, 64).toString('hex');
  return hash === verify;
}

function createSession(user) {
  const token = uuidv4();
  sessions.set(token, { id: user.id, email: user.email, name: user.name, isAdmin: user.isAdmin });
  return token;
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const token = header.slice(7);
  const session = sessions.get(token);
  if (!session) {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
  req.user = session;
  req.token = token;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user.isAdmin) {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, 'uploads');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${uuidv4()}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('File type not supported. Allowed: images, videos, audio, PDF, text'));
    }
  }
});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.post('/api/register', (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email, and password are required' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }
  const users = readUsers();
  if (users.find(u => u.email.toLowerCase() === email.toLowerCase())) {
    return res.status(409).json({ error: 'Email already registered' });
  }
  const isAdmin = users.length === 0;
  const user = {
    id: uuidv4(),
    name,
    email: email.toLowerCase(),
    password: hashPassword(password),
    isAdmin,
    createdAt: new Date().toISOString()
  };
  users.push(user);
  writeUsers(users);

  if (isAdmin) {
    const memories = readData();
    let changed = false;
    memories.forEach(m => {
      if (!m.userId) { m.userId = user.id; changed = true; }
    });
    if (changed) writeData(memories);
  }

  const token = createSession(user);
  res.status(201).json({ token, user: { id: user.id, name: user.name, email: user.email, isAdmin: user.isAdmin } });
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }
  const users = readUsers();
  const user = users.find(u => u.email.toLowerCase() === email.toLowerCase());
  if (!user || !verifyPassword(password, user.password)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  const token = createSession(user);
  res.json({ token, user: { id: user.id, name: user.name, email: user.email, isAdmin: user.isAdmin } });
});

app.post('/api/logout', requireAuth, (req, res) => {
  sessions.delete(req.token);
  res.json({ success: true });
});

app.get('/api/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

app.post('/api/upload', requireAuth, (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: `File too large. Max size: ${MAX_FILE_SIZE / 1024 / 1024}MB` });
      }
      return res.status(400).json({ error: err.message });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }
    const caption = req.body.caption || '';
    const fileInfo = {
      id: uuidv4(),
      userId: req.user.id,
      sharedWith: [],
      filename: req.file.filename,
      originalName: req.file.originalname,
      caption,
      mimetype: req.file.mimetype,
      size: req.file.size,
      type: req.file.mimetype.startsWith('video') ? 'video'
        : req.file.mimetype.startsWith('audio') ? 'audio'
        : req.file.mimetype.startsWith('image') ? 'image'
        : 'file',
      uploadedAt: new Date().toISOString()
    };
    const memories = readData();
    memories.push(fileInfo);
    writeData(memories);
    res.json(fileInfo);
  });
});

app.get('/api/memories', requireAuth, (req, res) => {
  const memories = readData();
  if (req.user.isAdmin) {
    return res.json(memories);
  }
  res.json(memories.filter(m => m.userId === req.user.id || (m.sharedWith || []).includes(req.user.id)));
});

app.delete('/api/memories/:id', requireAuth, (req, res) => {
  const memories = readData();
  const index = memories.findIndex(m => m.id === req.params.id);
  if (index === -1) {
    return res.status(404).json({ error: 'Memory not found' });
  }
  const memory = memories[index];
  if (!req.user.isAdmin && memory.userId !== req.user.id) {
    return res.status(403).json({ error: 'Not authorized to delete this memory' });
  }
  const filePath = path.join(__dirname, 'uploads', memory.filename);
  try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch {}
  memories.splice(index, 1);
  writeData(memories);
  res.json({ success: true });
});

app.post('/api/background', requireAuth, (req, res) => {
  upload.single('background')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    if (!req.file.mimetype.startsWith('image/')) {
      try { fs.unlinkSync(req.file.path); } catch {}
      return res.status(400).json({ error: 'Only image files are allowed' });
    }
    const bgDir = path.join(__dirname, 'public', 'bg');
    if (!fs.existsSync(bgDir)) {
      fs.mkdirSync(bgDir, { recursive: true });
    }
    const ext = path.extname(req.file.originalname);
    const newName = `background${ext}`;
    const newPath = path.join(bgDir, newName);
    try {
      const oldFiles = fs.readdirSync(bgDir);
      oldFiles.forEach(f => {
        try { fs.unlinkSync(path.join(bgDir, f)); } catch {}
      });
      fs.renameSync(req.file.path, newPath);
      res.json({ background: `bg/${newName}` });
    } catch (e) {
      try { fs.copyFileSync(req.file.path, newPath); fs.unlinkSync(req.file.path); } catch {}
      res.json({ background: `bg/${newName}` });
    }
  });
});

app.patch('/api/memories/:id', requireAuth, (req, res) => {
  const memories = readData();
  const index = memories.findIndex(m => m.id === req.params.id);
  if (index === -1) return res.status(404).json({ error: 'Memory not found' });
  const memory = memories[index];
  if (!req.user.isAdmin && memory.userId !== req.user.id) {
    return res.status(403).json({ error: 'Not authorized to edit this memory' });
  }
  if (req.body.caption !== undefined) memories[index].caption = req.body.caption;
  writeData(memories);
  res.json(memories[index]);
});

app.get('/api/users', requireAuth, (req, res) => {
  const users = readUsers();
  res.json(users.map(u => ({ id: u.id, name: u.name, email: u.email })));
});

app.post('/api/memories/:id/share', requireAuth, (req, res) => {
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: 'userId is required' });
  const memories = readData();
  const memory = memories.find(m => m.id === req.params.id);
  if (!memory) return res.status(404).json({ error: 'Memory not found' });
  if (memory.userId !== req.user.id) return res.status(403).json({ error: 'Only the owner can share' });
  if (!memory.sharedWith.includes(userId)) memory.sharedWith.push(userId);
  writeData(memories);
  res.json({ sharedWith: memory.sharedWith });
});

app.delete('/api/memories/:id/share/:userId', requireAuth, (req, res) => {
  const memories = readData();
  const memory = memories.find(m => m.id === req.params.id);
  if (!memory) return res.status(404).json({ error: 'Memory not found' });
  if (memory.userId !== req.user.id) return res.status(403).json({ error: 'Only the owner can unshare' });
  memory.sharedWith = memory.sharedWith.filter(id => id !== req.params.userId);
  writeData(memories);
  res.json({ sharedWith: memory.sharedWith });
});

app.post('/api/memories/:id/comments', requireAuth, (req, res) => {
  const { text } = req.body;
  if (!text || !text.trim()) return res.status(400).json({ error: 'Comment text is required' });
  const memories = readData();
  const memory = memories.find(m => m.id === req.params.id);
  if (!memory) return res.status(404).json({ error: 'Memory not found' });
  if (memory.userId !== req.user.id && !(memory.sharedWith || []).includes(req.user.id)) {
    return res.status(403).json({ error: 'Not authorized to comment' });
  }
  const comment = {
    id: uuidv4(),
    userId: req.user.id,
    userName: req.user.name,
    text: text.trim(),
    createdAt: new Date().toISOString(),
  };
  memory.comments.push(comment);
  writeData(memories);
  res.status(201).json(comment);
});

app.delete('/api/memories/:id/comments/:commentId', requireAuth, (req, res) => {
  const memories = readData();
  const memory = memories.find(m => m.id === req.params.id);
  if (!memory) return res.status(404).json({ error: 'Memory not found' });
  const idx = memory.comments.findIndex(c => c.id === req.params.commentId);
  if (idx === -1) return res.status(404).json({ error: 'Comment not found' });
  const comment = memory.comments[idx];
  if (comment.userId !== req.user.id && memory.userId !== req.user.id && !req.user.isAdmin) {
    return res.status(403).json({ error: 'Not authorized to delete this comment' });
  }
  memory.comments.splice(idx, 1);
  writeData(memories);
  res.json({ success: true });
});

app.post('/api/memories/:id/favorite', requireAuth, (req, res) => {
  const memories = readData();
  const memory = memories.find(m => m.id === req.params.id);
  if (!memory) return res.status(404).json({ error: 'Memory not found' });
  if (memory.userId !== req.user.id && !(memory.sharedWith || []).includes(req.user.id)) {
    return res.status(403).json({ error: 'Not authorized' });
  }
  const idx = memory.favoritedBy.indexOf(req.user.id);
  if (idx === -1) memory.favoritedBy.push(req.user.id);
  else memory.favoritedBy.splice(idx, 1);
  writeData(memories);
  res.json({ favoritedBy: memory.favoritedBy });
});

app.get('/api/admin/stats', requireAuth, requireAdmin, (req, res) => {
  const users = readUsers();
  const memories = readData();
  const totalStorage = memories.reduce((sum, m) => sum + (m.size || 0), 0);
  const typeCounts = {};
  memories.forEach(m => { typeCounts[m.type] = (typeCounts[m.type] || 0) + 1; });
  res.json({
    totalUsers: users.length,
    totalMemories: memories.length,
    totalStorage,
    typeCounts,
    recentUsers: users.slice(-5).reverse().map(u => ({ id: u.id, name: u.name, email: u.email, isAdmin: u.isAdmin, createdAt: u.createdAt })),
    recentMemories: memories.slice(-5).reverse().map(m => ({ id: m.id, originalName: m.originalName, type: m.type, size: m.size, uploadedAt: m.uploadedAt })),
  });
});

app.get('/api/download/:id', requireAuth, (req, res) => {
  const memories = readData();
  const memory = memories.find(m => m.id === req.params.id);
  if (!memory) return res.status(404).json({ error: 'Memory not found' });
  if (!req.user.isAdmin && memory.userId !== req.user.id && !(memory.sharedWith || []).includes(req.user.id)) {
    return res.status(403).json({ error: 'Not authorized to download this memory' });
  }
  const filePath = path.join(__dirname, 'uploads', memory.filename);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found' });
  res.download(filePath, memory.originalName);
});

app.get('/api/admin/users', requireAuth, requireAdmin, (req, res) => {
  const users = readUsers();
  res.json(users.map(u => ({ id: u.id, name: u.name, email: u.email, isAdmin: u.isAdmin, createdAt: u.createdAt })));
});

app.patch('/api/admin/users/:id', requireAuth, requireAdmin, (req, res) => {
  const users = readUsers();
  const user = users.find(u => u.id === req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.isAdmin && req.body.isAdmin === false && users.filter(u => u.isAdmin).length <= 1) {
    return res.status(400).json({ error: 'Cannot demote the last admin' });
  }
  if (req.body.isAdmin !== undefined) user.isAdmin = req.body.isAdmin;
  writeUsers(users);
  res.json({ id: user.id, name: user.name, email: user.email, isAdmin: user.isAdmin, createdAt: user.createdAt });
});

app.delete('/api/admin/users/:id', requireAuth, requireAdmin, (req, res) => {
  const users = readUsers();
  const idx = users.findIndex(u => u.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'User not found' });
  if (users[idx].isAdmin && users.filter(u => u.isAdmin).length <= 1) {
    return res.status(400).json({ error: 'Cannot delete the last admin' });
  }
  users.splice(idx, 1);
  writeUsers(users);
  const memories = readData();
  const remaining = memories.filter(m => m.userId !== req.params.id);
  if (remaining.length !== memories.length) writeData(remaining);
  res.json({ success: true });
});

app.delete('/api/admin/memories/:id', requireAuth, requireAdmin, (req, res) => {
  const memories = readData();
  const index = memories.findIndex(m => m.id === req.params.id);
  if (index === -1) return res.status(404).json({ error: 'Memory not found' });
  const memory = memories[index];
  const filePath = path.join(__dirname, 'uploads', memory.filename);
  try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch {}
  memories.splice(index, 1);
  writeData(memories);
  res.json({ success: true });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`A&H Moment running at http://localhost:${PORT}`);
});
