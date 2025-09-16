import express from 'express';
import cors from 'cors';

const app = express();
const PORT = 8000;

app.use(cors({
  origin: ['http://localhost:3000', 'http://localhost:5173'],
  credentials: true
}));
app.use(express.json());

// Test route
app.get('/api/test', (req, res) => {
  res.json({ message: 'Backend is working!', timestamp: new Date() });
});

// Mock student data endpoint
app.get('/api/students/me', (req, res) => {
  res.json({
    _id: '123',
    name: 'Test Student',
    email: 'test@example.com',
    roll: '001',
    stats: {
      totalClasses: 5,
      attended: 4
    }
  });
});

// Mock classes endpoint
app.get('/api/classes', (req, res) => {
  res.json([
    {
      _id: '1',
      title: 'Mathematics 101',
      subject: 'Mathematics',
      teacher: { name: 'Dr. Smith' },
      schedule: { start: new Date() },
      isJoined: false
    },
    {
      _id: '2',
      title: 'Physics 101',
      subject: 'Physics',
      teacher: { name: 'Dr. Johnson' },
      schedule: { start: new Date() },
      isJoined: true
    }
  ]);
});

app.listen(PORT, () => {
  console.log(`✅ Server running on http://localhost:${PORT}`);
  console.log(`✅ Test endpoint: http://localhost:${PORT}/api/test`);
});