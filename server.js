import express from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import { body, validationResult } from 'express-validator';
import crypto from 'crypto';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { validateEnvironment } from './config/validateEnv.js';
import connectDB from './config/database.js';
import { handleOnlineStatus } from './socket/onlineStatus.js';
import studentsRouter from './routes/students.js';

// Validate environment variables first
validateEnvironment();
import User from './models/User.js';
import OTP from './models/OTP.js';
import Attendance from './models/Attendance.js';
import Student from './models/Student.js';
import Class from './models/Class.js';
import Assignment from './models/Assignment.js';
import AssignmentSubmission from './models/AssignmentSubmission.js';
import StudentAttendance from './models/StudentAttendance.js';
import Notification from './models/Notification.js';
import Result from './models/Result.js';
import { sendOTP } from './config/emailService.js';
import { attendanceConfig, getAttendanceStatus, canUpdateStatus } from './config/attendanceConfig.js';
import upload, { setUploadType, getFileUrl } from './config/fileUpload.js';
import { validateEmail, getAccountByEmail } from './utils/emailValidator.js';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables
dotenv.config();

const app = express();
const server = createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL || (process.env.NODE_ENV === 'production' 
      ? ['https://yourdomain.com'] 
      : ['http://localhost:3000', 'http://localhost:5173']),
    methods: ['GET', 'POST']
  }
});

const PORT = process.env.PORT || 5001;
const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret-key';

// Rate limiting
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Increased for development
  message: { message: 'Too many attempts, please try again in 15 minutes' },
  standardHeaders: true,
  legacyHeaders: false,
});

const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // 100 requests per window
  standardHeaders: true,
  legacyHeaders: false,
});

// Connect to MongoDB
connectDB();

// Security middleware
app.use(helmet());
app.use(generalLimiter);
app.use(cors({
  origin: process.env.NODE_ENV === 'production' 
    ? ['https://yourdomain.com'] 
    : ['http://localhost:3000', 'http://localhost:5173', 'http://localhost:5174'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json({ limit: '10mb' }));

// Serve static files for uploads
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Routes
app.use('/api/students', studentsRouter);

// Validation middleware
const validateSignup = [
  body('fullName').trim().notEmpty().withMessage('Full name is required'),
  body('email').isEmail().withMessage('Valid email is required'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('role').isIn(['student', 'teacher']).withMessage('Role must be student or teacher')
];

const validateLogin = [
  body('email').isEmail().withMessage('Valid email is required'),
  body('password').notEmpty().withMessage('Password is required')
];

// Send OTP for email verification during signup
app.post('/api/send-signup-otp', authLimiter, async (req, res) => {
  try {
    const { email, fullName } = req.body;

    if (!email || !fullName) {
      return res.status(400).json({ message: 'Email and full name are required' });
    }

    // Check email uniqueness across both collections
    const emailValidation = await validateEmail(email);
    if (!emailValidation.isValid) {
      return res.status(400).json({ message: emailValidation.message });
    }

    // Delete any existing OTP for this email
    await OTP.deleteMany({ email });

    // Generate OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    
    // Store OTP in database
    const otpDoc = new OTP({
      email,
      fullName,
      otp
    });

    await otpDoc.save();

    try {
      await sendOTP(email, otp, fullName);
      res.json({
        message: 'OTP sent to your email',
        userId: otpDoc._id
      });
    } catch (emailError) {
      console.error('Email error:', emailError);
      await OTP.findByIdAndDelete(otpDoc._id);
      res.status(500).json({ message: 'Failed to send OTP' });
    }
  } catch (error) {
    console.error('Send OTP error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Signup endpoint (only after OTP verification)
app.post('/api/signup', authLimiter, validateSignup, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { fullName, email, password, role, otpVerified } = req.body;

    // Check if email was verified with OTP
    const otpDoc = await OTP.findOne({ email, verified: true }).sort({ createdAt: -1 });
    if (!otpDoc) {
      return res.status(400).json({ message: 'Please verify your email with OTP first' });
    }

    // Delete the OTP record after successful signup
    await OTP.deleteMany({ email });

    // Check email uniqueness across both collections
    const emailValidation = await validateEmail(email);
    if (!emailValidation.isValid) {
      return res.status(400).json({ message: emailValidation.message });
    }

    // Create new user
    const user = new User({
      fullName,
      email,
      password,
      role,
      isVerified: true,
      lastLogin: new Date()
    });

    await user.save();

    // Emit real-time event
    io.emit('userRegistered', {
      userId: user._id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      timestamp: new Date()
    });

    // Generate JWT token
    const token = jwt.sign(
      { userId: user._id, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.status(201).json({
      message: 'Account created successfully',
      token,
      user: user.toJSON()
    });
  } catch (error) {
    console.error('Signup error:', error);
    
    // Handle duplicate email error
    if (error.code === 11000 || error.message.includes('already exists')) {
      return res.status(400).json({ message: 'An account with this email already exists' });
    }
    
    res.status(500).json({ message: 'Server error' });
  }
});

// Login endpoint with OTP
app.post('/api/login', authLimiter, validateLogin, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { email, password } = req.body;

    // Find user
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    // Check password
    const isValidPassword = await user.comparePassword(password);
    if (!isValidPassword) {
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    // If 2FA is enabled, send OTP
    if (user.twoFactorEnabled) {
      const otp = user.generateOTP();
      await user.save();
      
      try {
        await sendOTP(user.email, otp, user.fullName);
        return res.json({
          message: 'OTP sent to your email',
          requiresOTP: true,
          userId: user._id
        });
      } catch (emailError) {
        console.error('Email error:', emailError);
        return res.status(500).json({ message: 'Failed to send OTP' });
      }
    }

    // Update last login and online status
    user.lastLogin = new Date();
    user.isOnline = true;
    user.lastSeen = new Date();
    await user.save();

    // Emit real-time login event
    io.emit('userLoggedIn', {
      userId: user._id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      timestamp: user.lastLogin
    });

    // Generate JWT token
    const token = jwt.sign(
      { userId: user._id, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      message: 'Login successful',
      token,
      user: user.toJSON()
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Protected route example
app.get('/api/profile', async (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({ message: 'No token provided' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.userId);
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json({
      user: user.toJSON()
    });
  } catch (error) {
    res.status(401).json({ message: 'Invalid token' });
  }
});

// Forgot password endpoint - send OTP
app.post('/api/forgot-password', authLimiter, async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: 'Email is required' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({ message: 'User not found' });
    }

    const otp = user.generateOTP();
    await user.save();
    
    try {
      await sendOTP(user.email, otp, user.fullName);
      res.json({
        message: 'Password reset OTP sent to your email',
        userId: user._id
      });
    } catch (emailError) {
      console.error('Email error:', emailError);
      res.status(500).json({ message: 'Failed to send OTP' });
    }
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Verify OTP for password reset
app.post('/api/verify-reset-otp', authLimiter, async (req, res) => {
  try {
    const { userId, otp } = req.body;

    if (!userId || !otp) {
      return res.status(400).json({ message: 'User ID and OTP are required' });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(400).json({ message: 'User not found' });
    }

    if (!user.otp || user.otp !== otp || user.otpExpires < new Date()) {
      return res.status(400).json({ message: 'Invalid or expired OTP' });
    }

    res.json({ message: 'OTP verified successfully' });
  } catch (error) {
    console.error('Reset OTP verification error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Reset password endpoint
app.post('/api/reset-password', authLimiter, async (req, res) => {
  try {
    const { userId, otp, password } = req.body;

    if (!userId || !otp || !password) {
      return res.status(400).json({ message: 'User ID, OTP and password are required' });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(400).json({ message: 'User not found' });
    }

    if (!user.otp || user.otp !== otp || user.otpExpires < new Date()) {
      return res.status(400).json({ message: 'Invalid or expired OTP' });
    }

    user.password = password;
    user.otp = undefined;
    user.otpExpires = undefined;
    await user.save();

    res.json({ message: 'Password reset successfully' });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Update profile endpoint with real-time updates
app.put('/api/profile', async (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({ message: 'No token provided' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const { fullName, phone, bio, dateOfBirth, address } = req.body;
    
    const user = await User.findByIdAndUpdate(
      decoded.userId,
      {
        fullName,
        'profile.phone': phone,
        'profile.bio': bio,
        'profile.dateOfBirth': dateOfBirth,
        'profile.address': address
      },
      { new: true, runValidators: true }
    );
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Emit real-time profile update
    io.to(`user_${user._id}`).emit('profileUpdated', {
      user: user.toJSON(),
      timestamp: new Date()
    });

    // Emit to admin dashboard
    io.emit('userDataChanged', {
      userId: user._id,
      type: 'profile_update',
      data: user.toJSON(),
      timestamp: new Date()
    });

    res.json({
      message: 'Profile updated successfully',
      user: user.toJSON()
    });
  } catch (error) {
    console.error('Profile update error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Verify OTP endpoint (for email verification during signup)
app.post('/api/verify-otp', authLimiter, async (req, res) => {
  try {
    const { userId, otp } = req.body;

    if (!userId || !otp) {
      return res.status(400).json({ message: 'User ID and OTP are required' });
    }

    // Get OTP data from database
    const otpDoc = await OTP.findById(userId);
    if (!otpDoc) {
      return res.status(400).json({ message: 'OTP session not found or expired' });
    }

    // Check if OTP is valid and not expired
    if (otpDoc.otp !== otp || otpDoc.expires < new Date()) {
      return res.status(400).json({ message: 'Invalid or expired OTP' });
    }

    // Mark OTP as verified
    otpDoc.verified = true;
    await otpDoc.save();

    res.json({
      message: 'Email verified successfully',
      verified: true
    });
  } catch (error) {
    console.error('OTP verification error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Resend OTP endpoint
app.post('/api/resend-otp', authLimiter, async (req, res) => {
  try {
    const { userId } = req.body;

    if (!userId) {
      return res.status(400).json({ message: 'User ID is required' });
    }

    // Get existing OTP data
    const otpDoc = await OTP.findById(userId);
    if (!otpDoc) {
      return res.status(400).json({ message: 'OTP session not found' });
    }

    // Generate new OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    
    // Update OTP data
    otpDoc.otp = otp;
    otpDoc.expires = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes
    otpDoc.verified = false;
    await otpDoc.save();
    
    try {
      await sendOTP(otpDoc.email, otp, otpDoc.fullName);
      res.json({ message: 'OTP resent successfully' });
    } catch (emailError) {
      console.error('Email error:', emailError);
      res.status(500).json({ message: 'Failed to resend OTP' });
    }
  } catch (error) {
    console.error('Resend OTP error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Verify OTP for login (2FA)
app.post('/api/verify-login-otp', authLimiter, async (req, res) => {
  try {
    const { userId, otp } = req.body;

    if (!userId || !otp) {
      return res.status(400).json({ message: 'User ID and OTP are required' });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(400).json({ message: 'User not found' });
    }

    // Check if OTP is valid and not expired
    if (!user.otp || user.otp !== otp || user.otpExpires < new Date()) {
      return res.status(400).json({ message: 'Invalid or expired OTP' });
    }

    // Clear OTP and update last login and online status
    user.otp = undefined;
    user.otpExpires = undefined;
    user.lastLogin = new Date();
    user.isOnline = true;
    user.lastSeen = new Date();
    await user.save();

    // Emit real-time login event
    io.emit('userLoggedIn', {
      userId: user._id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      timestamp: user.lastLogin
    });

    // Generate JWT token
    const token = jwt.sign(
      { userId: user._id, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      message: 'Login successful',
      token,
      user: user.toJSON()
    });
  } catch (error) {
    console.error('Login OTP verification error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Send OTP for direct login
app.post('/api/send-login-otp', authLimiter, async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: 'Email is required' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({ message: 'User not found' });
    }

    const otp = user.generateOTP();
    await user.save();
    
    try {
      await sendOTP(user.email, otp, user.fullName);
      res.json({
        message: 'OTP sent to your email',
        userId: user._id
      });
    } catch (emailError) {
      console.error('Email error:', emailError);
      res.status(500).json({ message: 'Failed to send OTP' });
    }
  } catch (error) {
    console.error('Send OTP error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Enable/Disable 2FA endpoint
app.post('/api/toggle-2fa', async (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({ message: 'No token provided' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const { enable } = req.body;
    
    const user = await User.findById(decoded.userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    user.twoFactorEnabled = enable;
    await user.save();

    // If enabling 2FA, send a test OTP
    if (enable) {
      const otp = user.generateOTP();
      await user.save();
      
      try {
        await sendOTP(user.email, otp, user.fullName);
      } catch (emailError) {
        console.error('Test OTP email error:', emailError);
      }
    }

    res.json({
      message: `Two-factor authentication ${enable ? 'enabled' : 'disabled'}${enable ? '. Test OTP sent to your email.' : ''}`,
      twoFactorEnabled: user.twoFactorEnabled
    });
  } catch (error) {
    console.error('Toggle 2FA error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});



// Verify current password endpoint
app.post('/api/verify-current-password', authLimiter, async (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({ message: 'No token provided' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const { currentPassword } = req.body;
    
    if (!currentPassword) {
      return res.status(400).json({ message: 'Current password is required' });
    }

    const user = await User.findById(decoded.userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Verify current password
    const isValidPassword = await user.comparePassword(currentPassword);
    if (!isValidPassword) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    res.json({ message: 'Password verified successfully' });
  } catch (error) {
    console.error('Verify password error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Change password endpoint (without OTP)
app.post('/api/change-password', authLimiter, async (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({ message: 'No token provided' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const { currentPassword, newPassword } = req.body;
    
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Current and new passwords are required' });
    }

    const user = await User.findById(decoded.userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Verify current password
    const isValidPassword = await user.comparePassword(currentPassword);
    if (!isValidPassword) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    // Update password
    user.password = newPassword;
    await user.save();

    // Emit real-time password change notification
    io.to(`user_${user._id}`).emit('passwordChanged', {
      message: 'Password changed successfully',
      timestamp: new Date()
    });

    res.json({ message: 'Password changed successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Store online users
const onlineUsers = new Map();

// Initialize online status tracking
handleOnlineStatus(io);

// Socket.IO connection handling
io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  // Handle authentication and room joining
  socket.on('authenticate', async (data) => {
    try {
      const { token, role, userId } = data;
      
      if (!token || !role || !userId) {
        socket.emit('authError', { message: 'Missing authentication data' });
        return;
      }

      // Verify JWT token
      const decoded = jwt.verify(token, JWT_SECRET);
      if (decoded.userId !== userId) {
        socket.emit('authError', { message: 'Invalid token' });
        return;
      }

      // Store user info on socket
      socket.userId = userId;
      socket.userRole = role;

      // Add user to online users map
      onlineUsers.set(userId, {
        socketId: socket.id,
        userId,
        role,
        status: 'online',
        lastSeen: new Date(),
        connectedAt: new Date()
      });

      // Join appropriate room based on role
      if (role === 'teacher') {
        socket.join(`teacher_${userId}`);
        console.log(`Teacher ${userId} joined room teacher_${userId}`);
      } else if (role === 'student') {
        socket.join(`student_${userId}`);
        console.log(`Student ${userId} joined room student_${userId}`);
        
        // Notify teachers about student coming online
        const user = await User.findById(userId);
        if (user) {
          // Get all classes this student is enrolled in
          const enrolledClasses = await Class.find({ 
            'students.studentId': userId,
            isActive: true 
          }).populate('teacher', '_id');
          
          // Notify all teachers of these classes
          enrolledClasses.forEach(cls => {
            io.to(`teacher_${cls.teacher._id}`).emit('studentStatusChanged', {
              studentId: userId,
              studentName: user.fullName,
              status: 'online',
              timestamp: new Date(),
              classId: cls._id,
              className: cls.title
            });
          });
        }
      }

      socket.emit('authenticated', { success: true });
    } catch (error) {
      console.error('Socket auth error:', error);
      socket.emit('authError', { message: 'Authentication failed' });
    }
  });

  // Handle class room joining
  socket.on('joinClassRoom', (classId) => {
    socket.join(`class_${classId}`);
    console.log(`Socket ${socket.id} joined class room class_${classId}`);
  });

  // Handle heartbeat to keep user active
  socket.on('heartbeat', () => {
    if (socket.userId && onlineUsers.has(socket.userId)) {
      const userInfo = onlineUsers.get(socket.userId);
      userInfo.lastSeen = new Date();
      onlineUsers.set(socket.userId, userInfo);
    }
  });

  socket.on('disconnect', async () => {
    console.log('User disconnected:', socket.id);
    
    if (socket.userId) {
      const userInfo = onlineUsers.get(socket.userId);
      if (userInfo && userInfo.role === 'student') {
        // Notify teachers about student going offline
        const user = await User.findById(socket.userId);
        if (user) {
          // Get all classes this student is enrolled in
          const enrolledClasses = await Class.find({ 
            'students.studentId': socket.userId,
            isActive: true 
          }).populate('teacher', '_id');
          
          // Notify all teachers of these classes
          enrolledClasses.forEach(cls => {
            io.to(`teacher_${cls.teacher._id}`).emit('studentStatusChanged', {
              studentId: socket.userId,
              studentName: user.fullName,
              status: 'offline',
              timestamp: new Date(),
              classId: cls._id,
              className: cls.title
            });
          });
        }
      }
      
      // Remove user from online users
      onlineUsers.delete(socket.userId);
    }
  });
});

// Middleware to authenticate token
const authenticateToken = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) {
    return res.status(401).json({ message: 'No token provided' });
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    res.status(401).json({ message: 'Invalid token' });
  }
};

// Get attendance for today
app.get('/api/attendance/today', authenticateToken, async (req, res) => {
  try {
    const { classId = 'default' } = req.query;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    // Check if attendance already exists for today
    let attendance = await Attendance.findOne({
      teacherId: req.user.userId,
      classId,
      date: { $gte: today, $lt: tomorrow }
    });

    if (!attendance) {
      // Get students from database or use defaults
      let students;
      try {
        const dbStudents = await Student.find({ classId, isActive: true }).sort({ rollNo: 1 });
        if (dbStudents.length > 0) {
          students = dbStudents.map((student, index) => ({
            id: index + 1,
            rollNo: student.rollNo,
            name: student.name,
            status: 'present'
          }));
        } else {
          // Fallback to default students
          students = [
            { id: 1, rollNo: '001', name: 'John Smith', status: 'present' },
            { id: 2, rollNo: '002', name: 'Emma Johnson', status: 'present' },
            { id: 3, rollNo: '003', name: 'Michael Brown', status: 'absent' },
            { id: 4, rollNo: '004', name: 'Sarah Davis', status: 'present' },
            { id: 5, rollNo: '005', name: 'David Wilson', status: 'present' },
            { id: 6, rollNo: '006', name: 'Lisa Anderson', status: 'absent' },
            { id: 7, rollNo: '007', name: 'James Taylor', status: 'present' },
            { id: 8, rollNo: '008', name: 'Maria Garcia', status: 'present' }
          ];
        }
      } catch (studentError) {
        console.error('Error fetching students:', studentError);
        students = [
          { id: 1, rollNo: '001', name: 'John Smith', status: 'present' },
          { id: 2, rollNo: '002', name: 'Emma Johnson', status: 'present' },
          { id: 3, rollNo: '003', name: 'Michael Brown', status: 'absent' },
          { id: 4, rollNo: '004', name: 'Sarah Davis', status: 'present' },
          { id: 5, rollNo: '005', name: 'David Wilson', status: 'present' },
          { id: 6, rollNo: '006', name: 'Lisa Anderson', status: 'absent' },
          { id: 7, rollNo: '007', name: 'James Taylor', status: 'present' },
          { id: 8, rollNo: '008', name: 'Maria Garcia', status: 'present' }
        ];
      }
      return res.json({ students });
    }

    res.json({ students: attendance.students });
  } catch (error) {
    console.error('Get attendance error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Save attendance
app.post('/api/attendance/save', authenticateToken, async (req, res) => {
  try {
    const { students, classId } = req.body;
    
    console.log('Received attendance save request:', { students: students?.length, classId });
    
    if (!students || !Array.isArray(students)) {
      console.log('Invalid students data:', students);
      return res.status(400).json({ message: 'Students data is required' });
    }

    if (!classId) {
      console.log('Missing classId');
      return res.status(400).json({ message: 'Class ID is required' });
    }

    // Create new attendance record
    const attendanceData = {
      teacherId: req.user.userId,
      classId: classId.toString(),
      students: students.map((student, index) => ({
        id: index + 1,
        rollNo: student.rollNo || `${String(index + 1).padStart(3, '0')}`,
        name: student.name,
        status: student.status || 'absent',
        markedAt: new Date()
      })),
      date: new Date()
    };
    
    console.log('Creating attendance with data:', attendanceData);
    
    const attendance = new Attendance(attendanceData);
    await attendance.save();
    
    console.log('Attendance saved successfully');

    res.json({ message: 'Attendance saved successfully', attendance });
  } catch (error) {
    console.error('Save attendance error:', error);
    console.error('Error details:', error.message);
    res.status(500).json({ message: 'Failed to save attendance', error: error.message });
  }
});

// Get attendance history
app.get('/api/attendance/history', authenticateToken, async (req, res) => {
  try {
    const { classId = 'default', startDate, endDate, page = 1, limit = 10 } = req.query;
    
    const query = {
      teacherId: req.user.userId,
      classId
    };

    if (startDate || endDate) {
      query.date = {};
      if (startDate) query.date.$gte = new Date(startDate);
      if (endDate) query.date.$lte = new Date(endDate);
    }

    const skip = (page - 1) * limit;
    const attendance = await Attendance.find(query)
      .sort({ date: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .populate('teacherId', 'fullName email');

    const total = await Attendance.countDocuments(query);

    res.json({
      attendance,
      pagination: {
        current: parseInt(page),
        total: Math.ceil(total / limit),
        count: total
      }
    });
  } catch (error) {
    console.error('Get attendance history error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Get attendance by date
app.get('/api/attendance/date/:date', authenticateToken, async (req, res) => {
  try {
    const { date } = req.params;
    const { classId = 'default' } = req.query;
    
    const targetDate = new Date(date);
    targetDate.setHours(0, 0, 0, 0);
    const nextDay = new Date(targetDate);
    nextDay.setDate(nextDay.getDate() + 1);

    const attendance = await Attendance.findOne({
      teacherId: req.user.userId,
      classId,
      date: { $gte: targetDate, $lt: nextDay }
    }).populate('teacherId', 'fullName email');

    if (!attendance) {
      return res.status(404).json({ message: 'No attendance record found for this date' });
    }

    res.json({ attendance });
  } catch (error) {
    console.error('Get attendance by date error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Get attendance statistics
app.get('/api/attendance/stats', authenticateToken, async (req, res) => {
  try {
    const { classId = 'default', startDate, endDate } = req.query;
    
    const matchQuery = {
      teacherId: req.user.userId,
      classId
    };

    if (startDate || endDate) {
      matchQuery.date = {};
      if (startDate) matchQuery.date.$gte = new Date(startDate);
      if (endDate) matchQuery.date.$lte = new Date(endDate);
    }

    const stats = await Attendance.aggregate([
      { $match: matchQuery },
      {
        $group: {
          _id: null,
          totalDays: { $sum: 1 },
          avgPresent: { $avg: '$presentCount' },
          avgAbsent: { $avg: '$absentCount' },
          totalPresent: { $sum: '$presentCount' },
          totalAbsent: { $sum: '$absentCount' }
        }
      }
    ]);

    const result = stats[0] || {
      totalDays: 0,
      avgPresent: 0,
      avgAbsent: 0,
      totalPresent: 0,
      totalAbsent: 0
    };

    res.json({ stats: result });
  } catch (error) {
    console.error('Get attendance stats error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Student Dashboard Endpoints

// Get student attendance stats
app.get('/api/students/:id/attendance-stats', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    
    // Check if requesting own stats or if user is teacher/admin
    if (req.user.userId !== id && req.user.role === 'student') {
      return res.status(403).json({ message: 'Access denied' });
    }

    const stats = await StudentAttendance.getStudentStats(id);
    res.json(stats);
  } catch (error) {
    console.error('Get attendance stats error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get current user's attendance stats (for /api/students/me endpoint)
app.get('/api/students/me/attendance-stats', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'student') {
      return res.status(403).json({ message: 'Access denied. Students only.' });
    }

    const stats = await StudentAttendance.getStudentStats(req.user.userId);
    res.json(stats);
  } catch (error) {
    console.error('Get attendance stats error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get student's weekly timetable
app.get('/api/students/me/timetable', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'student') {
      return res.status(403).json({ message: 'Access denied. Students only.' });
    }

    // Get student's enrolled classes with schedule
    const enrolledClasses = await Class.find({ 
      'students.studentId': req.user.userId,
      isActive: true
    }).populate('teacher', 'fullName');

    // Group classes by day of week
    const timetable = {
      'Monday': [],
      'Tuesday': [],
      'Wednesday': [],
      'Thursday': [],
      'Friday': [],
      'Saturday': [],
      'Sunday': []
    };

    enrolledClasses.forEach(cls => {
      if (cls.schedule && cls.schedule.start && cls.schedule.end) {
        const startDate = new Date(cls.schedule.start);
        const endDate = new Date(cls.schedule.end);
        const dayName = startDate.toLocaleDateString('en-US', { weekday: 'long' });
        
        const timeSlot = {
          classId: cls._id,
          title: cls.title,
          subject: cls.subject,
          teacherName: cls.teacher.fullName,
          time: `${startDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}-${endDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          startTime: cls.schedule.start,
          endTime: cls.schedule.end,
          room: 'Online' // Default for now
        };
        
        if (timetable[dayName]) {
          timetable[dayName].push(timeSlot);
        }
      }
    });

    // Sort time slots by start time for each day
    Object.keys(timetable).forEach(day => {
      timetable[day].sort((a, b) => new Date(a.startTime) - new Date(b.startTime));
    });

    // Convert to array format for easier frontend consumption
    const timetableArray = Object.keys(timetable).map(day => ({
      day,
      slots: timetable[day]
    }));

    res.json(timetableArray);
  } catch (error) {
    console.error('Get timetable error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get all students for teacher (to see who can be added to classes)
app.get('/api/teacher/all-students', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'teacher') {
      return res.status(403).json({ message: 'Access denied. Teachers only.' });
    }

    // Get all students from User collection
    const students = await User.find({ 
      role: 'student',
      isActive: true 
    }).select('fullName email profile.rollNo createdAt').sort({ fullName: 1 });

    const formattedStudents = students.map(student => ({
      _id: student._id,
      name: student.fullName,
      email: student.email,
      rollNo: student.profile?.rollNo || 'N/A',
      joinedAt: student.createdAt
    }));

    res.json(formattedStudents);
  } catch (error) {
    console.error('Get all students error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get connection statistics for dashboard
app.get('/api/connection-stats', authenticateToken, async (req, res) => {
  try {
    const stats = {
      totalUsers: 0,
      totalTeachers: 0,
      totalStudents: 0,
      totalClasses: 0,
      activeClassCodes: 0,
      totalConnections: 0
    };

    // Get user counts
    const [teachers, students, classes] = await Promise.all([
      User.countDocuments({ role: 'teacher', isActive: true }),
      User.countDocuments({ role: 'student', isActive: true }),
      Class.countDocuments({ isActive: true })
    ]);

    stats.totalTeachers = teachers;
    stats.totalStudents = students;
    stats.totalUsers = teachers + students;
    stats.totalClasses = classes;

    // Get active class codes count
    const activeCodeClasses = await Class.countDocuments({
      isActive: true,
      classCode: { $exists: true, $ne: null },
      codeExpiresAt: { $gt: new Date() }
    });
    stats.activeClassCodes = activeCodeClasses;

    // Get total connections (student enrollments)
    const allClasses = await Class.find({ isActive: true });
    stats.totalConnections = allClasses.reduce((total, cls) => total + cls.students.length, 0);

    res.json(stats);
  } catch (error) {
    console.error('Get connection stats error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get today's attendance for current student
app.get('/api/students/me/today-attendance', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'student') {
      return res.status(403).json({ message: 'Access denied. Students only.' });
    }

    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD format
    
    const todayAttendance = await StudentAttendance.find({
      studentId: req.user.userId,
      date: today
    });

    // Convert to object with classId as key and status as value
    const attendanceMap = {};
    todayAttendance.forEach(record => {
      attendanceMap[record.classId.toString()] = record.status;
    });

    res.json(attendanceMap);
  } catch (error) {
    console.error('Get today attendance error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get next upcoming class for student
app.get('/api/students/me/next-class', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'student') {
      return res.status(403).json({ message: 'Access denied. Students only.' });
    }

    const now = new Date();
    
    // Get student's enrolled classes with upcoming schedules
    const enrolledClasses = await Class.find({ 
      'students.studentId': req.user.userId,
      isActive: true,
      'schedule.start': { $gt: now }
    }).populate('teacher', 'fullName')
      .sort({ 'schedule.start': 1 })
      .limit(1);

    if (enrolledClasses.length === 0) {
      return res.json(null);
    }

    const nextClass = enrolledClasses[0];
    const startTime = new Date(nextClass.schedule.start);
    const timeUntil = startTime - now;
    
    // Calculate countdown
    const hours = Math.floor(timeUntil / (1000 * 60 * 60));
    const minutes = Math.floor((timeUntil % (1000 * 60 * 60)) / (1000 * 60));
    
    let countdown = '';
    if (hours > 0) {
      countdown = `${hours}h ${minutes}m`;
    } else if (minutes > 0) {
      countdown = `${minutes}m`;
    } else {
      countdown = 'Starting soon';
    }

    const nextClassData = {
      _id: nextClass._id,
      title: nextClass.title,
      subject: nextClass.subject,
      teacher: nextClass.teacher.fullName,
      startTime: nextClass.schedule.start,
      endTime: nextClass.schedule.end,
      time: startTime.toLocaleString(),
      countdown: countdown,
      canJoin: timeUntil <= 10 * 60 * 1000 // Can join 10 minutes before
    };

    res.json(nextClassData);
  } catch (error) {
    console.error('Get next class error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get available classes
app.get('/api/classes', authenticateToken, async (req, res) => {
  try {
    console.log('Classes endpoint called by user:', req.user);
    
    // Return sample classes for students
    const sampleClasses = [
      {
        _id: '507f1f77bcf86cd799439011',
        title: 'Advanced Mathematics',
        subject: 'Mathematics',
        teacher: {
          _id: '507f1f77bcf86cd799439012',
          name: 'Dr. Smith'
        },
        studentsCount: 25,
        isJoined: false
      },
      {
        _id: '507f1f77bcf86cd799439013',
        title: 'Physics Lab',
        subject: 'Physics',
        teacher: {
          _id: '507f1f77bcf86cd799439014',
          name: 'Prof. Johnson'
        },
        studentsCount: 18,
        isJoined: false
      },
      {
        _id: '507f1f77bcf86cd799439015',
        title: 'Chemistry Basics',
        subject: 'Chemistry',
        teacher: {
          _id: '507f1f77bcf86cd799439016',
          name: 'Dr. Brown'
        },
        studentsCount: 22,
        isJoined: false
      }
    ];
    
    console.log('Returning sample classes:', sampleClasses.length);
    res.json(sampleClasses);
  } catch (error) {
    console.error('Get classes error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get assignments for a class
app.get('/api/classes/:id/assignments', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;
    
    // Verify student is enrolled in the class
    if (req.user.role === 'student') {
      const classInfo = await Class.findById(id);
      if (!classInfo || !classInfo.students.some(s => s.studentId.toString() === userId)) {
        return res.status(403).json({ message: 'Not enrolled in this class' });
      }
    }
    
    // Get assignments for the class
    const assignments = await Assignment.find({ class: id })
      .populate('teacher', 'fullName')
      .populate('class', 'subject title')
      .sort({ createdAt: -1 });
    
    // Get submission status for each assignment if user is a student
    let assignmentsWithSubmissions = [];
    
    if (req.user.role === 'student') {
      for (const assignment of assignments) {
        const submission = await AssignmentSubmission.findOne({
          studentId: userId,
          assignmentId: assignment._id
        });
        
        assignmentsWithSubmissions.push({
          _id: assignment._id,
          title: assignment.title,
          description: assignment.description,
          dueDate: assignment.dueDate,
          files: assignment.files,
          createdAt: assignment.createdAt,
          class: assignment.class,
          submission: submission ? {
            submittedAt: submission.submittedAt,
            grade: submission.grade,
            feedback: submission.feedback,
            status: submission.status
          } : null
        });
      }
    } else {
      assignmentsWithSubmissions = assignments.map(assignment => ({
        _id: assignment._id,
        title: assignment.title,
        description: assignment.description,
        dueDate: assignment.dueDate,
        files: assignment.files,
        createdAt: assignment.createdAt,
        class: assignment.class
      }));
    }

    res.json(assignmentsWithSubmissions);
  } catch (error) {
    console.error('Get assignments error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Submit assignment
app.post('/api/classes/:id/assignments/:assignmentId/submit', 
  authenticateToken, 
  setUploadType('submissions'),
  upload.array('files', 5),
  async (req, res) => {
    try {
      if (req.user.role !== 'student') {
        return res.status(403).json({ message: 'Only students can submit assignments' });
      }

      const { id: classId, assignmentId } = req.params;
      const { textSubmission } = req.body;
      const userId = req.user.userId;

      // Verify student is enrolled in the class
      const classInfo = await Class.findById(classId);
      if (!classInfo || !classInfo.students.some(s => s.studentId.toString() === userId)) {
        return res.status(403).json({ message: 'Not enrolled in this class' });
      }

      // Verify assignment exists
      const assignment = await Assignment.findById(assignmentId).populate('class', 'subject title');
      if (!assignment || assignment.class._id.toString() !== classId) {
        return res.status(404).json({ message: 'Assignment not found' });
      }

      // Check if already submitted
      const existingSubmission = await AssignmentSubmission.findOne({
        studentId: userId,
        assignmentId: assignmentId
      });

      if (existingSubmission) {
        return res.status(400).json({ message: 'Assignment already submitted' });
      }

      // Process uploaded files
      const files = req.files ? req.files.map(file => ({
        url: getFileUrl(req, file.filename, 'submissions'),
        filename: file.filename,
        originalName: file.originalname,
        size: file.size,
        mimetype: file.mimetype
      })) : [];

      // Check if submission is late
      const isLate = new Date() > new Date(assignment.dueDate);

      // Create submission
      const submission = new AssignmentSubmission({
        studentId: userId,
        assignmentId: assignmentId,
        classId: classId,
        textSubmission: textSubmission || '',
        files: files,
        isLate: isLate
      });

      await submission.save();

      // Emit real-time notification to teacher
      const student = await User.findById(userId);
      io.to(`teacher_${assignment.teacher}`).emit('assignmentSubmitted', {
        assignmentId: assignmentId,
        assignmentTitle: assignment.title,
        className: assignment.class.title,
        studentName: student.fullName,
        submittedAt: submission.submittedAt,
        isLate: isLate
      });
      
      // Create notification for student
      await createNotification(
        userId,
        'Assignment Submitted',
        `Your assignment "${assignment.title}" has been submitted successfully${isLate ? ' (Late)' : ''}.`,
        'assignment',
        assignmentId,
        'Assignment'
      );
      
      // Create notification for teacher
      await createNotification(
        assignment.teacher,
        'New Assignment Submission',
        `${student.fullName} submitted assignment "${assignment.title}"${isLate ? ' (Late)' : ''}.`,
        'assignment',
        assignmentId,
        'Assignment'
      );

      res.json({
        message: 'Assignment submitted successfully',
        submission: {
          _id: submission._id,
          submittedAt: submission.submittedAt,
          isLate: submission.isLate,
          status: submission.status
        }
      });
    } catch (error) {
      console.error('Submit assignment error:', error);
      res.status(500).json({ message: 'Server error' });
    }
  }
);

// Generate class code for teacher
app.post('/api/classes/:classId/generate-code', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'teacher') {
      return res.status(403).json({ message: 'Access denied. Teachers only.' });
    }

    const { classId } = req.params;
    
    // Find class and verify teacher ownership
    const classInfo = await Class.findOne({ 
      _id: classId, 
      teacher: req.user.userId,
      isActive: true 
    });
    
    if (!classInfo) {
      return res.status(404).json({ message: 'Class not found or access denied' });
    }

    // Generate new class code
    const code = classInfo.generateClassCode();
    await classInfo.save();

    // Emit real-time update to teacher
    io.to(`teacher_${req.user.userId}`).emit('classCodeGenerated', {
      classId: classInfo._id,
      className: classInfo.title,
      classCode: code,
      expiresAt: classInfo.codeExpiresAt
    });

    res.json({
      message: 'Class code generated successfully',
      classCode: code,
      expiresAt: classInfo.codeExpiresAt,
      class: {
        _id: classInfo._id,
        title: classInfo.title,
        subject: classInfo.subject
      }
    });
  } catch (error) {
    console.error('Generate class code error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Remove student from class (for teachers)
app.delete('/api/classes/:classId/students/:studentId', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'teacher') {
      return res.status(403).json({ message: 'Access denied. Teachers only.' });
    }

    const { classId, studentId } = req.params;
    
    // Find class and verify teacher ownership
    const classInfo = await Class.findOne({ 
      _id: classId, 
      teacher: req.user.userId,
      isActive: true 
    });
    
    if (!classInfo) {
      return res.status(404).json({ message: 'Class not found or access denied' });
    }

    // Remove student from class
    const updatedClass = await Class.findByIdAndUpdate(
      classId,
      {
        $pull: {
          students: { studentId: studentId }
        }
      },
      { new: true }
    ).populate('students.studentId', 'fullName email');

    // Get student info for notification
    const student = await User.findById(studentId);
    
    // Emit real-time update to teacher
    io.to(`teacher_${req.user.userId}`).emit('studentRemoved', {
      classId: classInfo._id,
      className: classInfo.title,
      studentId: studentId,
      studentName: student?.fullName,
      studentsCount: updatedClass.students.length
    });

    // Notify student
    if (student) {
      io.to(`student_${studentId}`).emit('removedFromClass', {
        classId: classInfo._id,
        className: classInfo.title,
        subject: classInfo.subject
      });
    }

    res.json({
      message: 'Student removed from class successfully',
      studentsCount: updatedClass.students.length
    });
  } catch (error) {
    console.error('Remove student error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Join class using class code
app.post('/api/classes/join-with-code', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'student') {
      return res.status(403).json({ message: 'Access denied. Students only.' });
    }

    const { classCode } = req.body;
    const userId = req.user.userId;
    const joinTime = new Date();
    
    if (!classCode) {
      return res.status(400).json({ message: 'Class code is required' });
    }

    // Get student info
    const student = await User.findById(userId);
    if (!student) {
      return res.status(404).json({ message: 'Student not found' });
    }

    // Find class by code
    const classInfo = await Class.findOne({ 
      classCode: classCode.toUpperCase(),
      isActive: true 
    }).populate('teacher', 'fullName');
    
    if (!classInfo) {
      return res.status(404).json({ message: 'Invalid class code' });
    }

    // Check if code is still valid
    if (!classInfo.isCodeValid()) {
      return res.status(400).json({ message: 'Class code has expired' });
    }

    // Check if student is already enrolled
    const isAlreadyEnrolled = classInfo.students.some(s => s.studentId.toString() === userId);
    
    // Get today's date in YYYY-MM-DD format
    const today = joinTime.toISOString().split('T')[0];
    
    // Check if attendance record already exists for today
    const existingAttendance = await StudentAttendance.findOne({
      studentId: userId,
      classId: classInfo._id,
      date: today
    });

    let attendanceStatus = 'absent';
    let attendanceRecord = null;
    let canMarkAttendance = false;
    
    // Calculate attendance status based on class schedule
    if (classInfo.schedule && classInfo.schedule.start && classInfo.schedule.end) {
      const startTime = new Date(classInfo.schedule.start);
      const endTime = new Date(classInfo.schedule.end);
      const gracePeriodMinutes = 10;
      const graceEndTime = new Date(endTime.getTime() + (gracePeriodMinutes * 60 * 1000));

      if (joinTime >= startTime && joinTime <= endTime) {
        attendanceStatus = 'present';
        canMarkAttendance = true;
      } else if (joinTime > endTime && joinTime <= graceEndTime) {
        attendanceStatus = 'present';
        canMarkAttendance = true;
      } else if (joinTime > graceEndTime) {
        attendanceStatus = 'late';
        canMarkAttendance = true;
      } else {
        attendanceStatus = 'joined-early';
        canMarkAttendance = false;
      }

      // Create or update attendance record
      if (!existingAttendance && canMarkAttendance) {
        attendanceRecord = new StudentAttendance({
          studentId: userId,
          classId: classInfo._id,
          date: today,
          status: attendanceStatus === 'joined-early' ? 'absent' : attendanceStatus,
          joinedAt: joinTime,
          scheduledStartTime: startTime,
          scheduledEndTime: endTime,
          gracePeriodMinutes: gracePeriodMinutes
        });
        await attendanceRecord.save();
      } else if (existingAttendance && canMarkAttendance) {
        const statusPriority = { 'absent': 0, 'late': 1, 'present': 2 };
        const currentPriority = statusPriority[existingAttendance.status] || 0;
        const newPriority = statusPriority[attendanceStatus] || 0;
        
        if (newPriority > currentPriority) {
          existingAttendance.status = attendanceStatus;
          existingAttendance.joinedAt = joinTime;
          await existingAttendance.save();
          attendanceRecord = existingAttendance;
        } else {
          attendanceRecord = existingAttendance;
          attendanceStatus = existingAttendance.status;
        }
      } else if (existingAttendance) {
        attendanceRecord = existingAttendance;
        attendanceStatus = existingAttendance.status;
      }
    } else {
      // No schedule defined - mark as present by default
      if (!existingAttendance) {
        attendanceRecord = new StudentAttendance({
          studentId: userId,
          classId: classInfo._id,
          date: today,
          status: 'present',
          joinedAt: joinTime
        });
        await attendanceRecord.save();
        attendanceStatus = 'present';
      } else {
        attendanceRecord = existingAttendance;
        attendanceStatus = existingAttendance.status;
      }
    }

    // Add student to class if not already enrolled
    let updatedClass = classInfo;
    if (!isAlreadyEnrolled) {
      updatedClass = await Class.findByIdAndUpdate(
        classInfo._id,
        {
          $push: {
            students: {
              studentId: userId,
              name: student.fullName,
              joinedAt: joinTime
            }
          }
        },
        { new: true }
      ).populate('teacher', 'fullName');
    } else {
      // Update joinedAt time for existing enrollment
      await Class.findOneAndUpdate(
        { _id: classInfo._id, 'students.studentId': userId },
        { $set: { 'students.$.joinedAt': joinTime } }
      );
    }

    // Get updated attendance stats
    const attendanceStats = await StudentAttendance.getStudentStats(userId);

    // Emit socket.io events
    if (!isAlreadyEnrolled) {
      // Emit to teacher room
      io.to(`teacher_${updatedClass.teacher._id}`).emit('studentJoined', {
        classId: updatedClass._id,
        className: updatedClass.title,
        subject: updatedClass.subject,
        studentId: userId,
        name: student.fullName,
        joinedAt: joinTime,
        attendanceStatus: attendanceStatus,
        joinMethod: 'code'
      });

      // Emit to class room for class-specific updates
      io.to(`class_${updatedClass._id}`).emit('studentUpdated', {
        classId: updatedClass._id,
        studentsCount: updatedClass.students.length,
        latestStudent: {
          studentId: userId,
          name: student.fullName,
          attendanceStatus: attendanceStatus
        }
      });
    }

    // Emit attendance update
    if (attendanceRecord) {
      io.to(`student_${userId}`).emit('attendanceMarked', {
        classId: classInfo._id,
        className: updatedClass.title,
        subject: updatedClass.subject,
        date: today,
        status: attendanceStatus,
        joinedAt: joinTime,
        stats: attendanceStats
      });
    }

    // Format response
    const responseClass = {
      _id: updatedClass._id,
      title: updatedClass.title,
      subject: updatedClass.subject,
      link: updatedClass.link,
      schedule: updatedClass.schedule,
      teacher: {
        _id: updatedClass.teacher._id,
        name: updatedClass.teacher.fullName
      },
      students: updatedClass.students,
      isJoined: true
    };

    let message;
    if (attendanceStatus === 'joined-early') {
      message = isAlreadyEnrolled 
        ? 'Joined class. Attendance will be marked when class starts.' 
        : 'Successfully joined the class using code. Attendance will be marked when class starts.';
    } else {
      message = isAlreadyEnrolled 
        ? `Attendance marked as ${attendanceStatus}` 
        : `Successfully joined the class using code. Attendance: ${attendanceStatus}`;
    }

    res.json({
      message: message,
      class: responseClass,
      attendance: {
        status: attendanceStatus,
        date: today,
        joinedAt: joinTime,
        stats: attendanceStats,
        canMarkAttendance: canMarkAttendance
      },
      alreadyEnrolled: isAlreadyEnrolled
    });
  } catch (error) {
    console.error('Join class with code error:', error);
    if (error.code === 11000) {
      return res.status(409).json({ message: 'Attendance already marked for today' });
    }
    res.status(500).json({ message: 'Server error' });
  }
});

// Create a new class (for teachers)
app.post('/api/classes', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'teacher') {
      return res.status(403).json({ message: 'Access denied. Teachers only.' });
    }

    const { title, subject, description, schedule } = req.body;
    
    if (!title || !subject) {
      return res.status(400).json({ message: 'Title and subject are required' });
    }

    const newClass = new Class({
      title,
      subject,
      description,
      teacher: req.user.userId,
      schedule: schedule || {},
      students: []
    });

    await newClass.save();
    await newClass.populate('teacher', 'fullName');

    res.status(201).json({
      message: 'Class created successfully',
      class: {
        _id: newClass._id,
        title: newClass.title,
        subject: newClass.subject,
        description: newClass.description,
        schedule: newClass.schedule,
        teacher: {
          _id: newClass.teacher._id,
          name: newClass.teacher.fullName
        },
        students: newClass.students,
        studentsCount: newClass.students.length,
        classCode: newClass.classCode,
        codeExpiresAt: newClass.codeExpiresAt,
        isCodeValid: newClass.isCodeValid(),
        createdAt: newClass.createdAt
      }
    });
  } catch (error) {
    console.error('Create class error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get online students status
app.get('/api/teacher/online-students', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'teacher') {
      return res.status(403).json({ message: 'Access denied. Teachers only.' });
    }

    // Get all classes taught by this teacher
    const classes = await Class.find({ 
      teacher: req.user.userId,
      isActive: true 
    }).populate('students.studentId', 'fullName email');

    // Get all enrolled students
    const allStudents = [];
    classes.forEach(cls => {
      cls.students.forEach(student => {
        const existingStudent = allStudents.find(s => s.studentId === student.studentId._id.toString());
        if (!existingStudent) {
          allStudents.push({
            studentId: student.studentId._id.toString(),
            name: student.studentId.fullName,
            email: student.studentId.email,
            classes: [{ classId: cls._id, className: cls.title, subject: cls.subject }]
          });
        } else {
          existingStudent.classes.push({ classId: cls._id, className: cls.title, subject: cls.subject });
        }
      });
    });

    // Add online status to each student
    const studentsWithStatus = allStudents.map(student => {
      const onlineInfo = onlineUsers.get(student.studentId);
      return {
        ...student,
        isOnline: !!onlineInfo,
        status: onlineInfo ? onlineInfo.status : 'offline',
        lastSeen: onlineInfo ? onlineInfo.lastSeen : null,
        connectedAt: onlineInfo ? onlineInfo.connectedAt : null
      };
    });

    res.json(studentsWithStatus);
  } catch (error) {
    console.error('Get online students error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get teacher's classes with codes
app.get('/api/teacher/classes', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'teacher') {
      return res.status(403).json({ message: 'Access denied. Teachers only.' });
    }

    const classes = await Class.find({ 
      teacher: req.user.userId,
      isActive: true 
    }).populate('students.studentId', 'fullName email').sort({ createdAt: -1 });

    const formattedClasses = classes.map(cls => ({
      _id: cls._id,
      title: cls.title,
      subject: cls.subject,
      schedule: cls.schedule,
      studentsCount: cls.students.length,
      classCode: cls.classCode,
      codeExpiresAt: cls.codeExpiresAt,
      isCodeValid: cls.isCodeValid(),
      students: cls.students.map(student => {
        const onlineInfo = onlineUsers.get(student.studentId._id.toString());
        return {
          _id: student.studentId._id,
          name: student.studentId.fullName,
          email: student.studentId.email,
          joinedAt: student.joinedAt,
          isOnline: !!onlineInfo,
          status: onlineInfo ? onlineInfo.status : 'offline',
          lastSeen: onlineInfo ? onlineInfo.lastSeen : null
        };
      }),
      createdAt: cls.createdAt
    }));

    res.json(formattedClasses);
  } catch (error) {
    console.error('Get teacher classes error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get specific class details with students
app.get('/api/classes/:classId', authenticateToken, async (req, res) => {
  try {
    const { classId } = req.params;
    
    const classInfo = await Class.findById(classId)
      .populate('teacher', 'fullName')
      .populate('students.studentId', 'fullName email');
    
    if (!classInfo) {
      return res.status(404).json({ message: 'Class not found' });
    }

    // Check if user has access to this class
    if (req.user.role === 'teacher' && classInfo.teacher._id.toString() !== req.user.userId) {
      return res.status(403).json({ message: 'Access denied' });
    }
    
    if (req.user.role === 'student') {
      const isEnrolled = classInfo.students.some(s => s.studentId.toString() === req.user.userId);
      if (!isEnrolled) {
        return res.status(403).json({ message: 'Not enrolled in this class' });
      }
    }

    const formattedClass = {
      _id: classInfo._id,
      title: classInfo.title,
      subject: classInfo.subject,
      schedule: classInfo.schedule,
      teacher: {
        _id: classInfo.teacher._id,
        name: classInfo.teacher.fullName
      },
      students: req.user.role === 'teacher' ? classInfo.students.map(student => ({
        _id: student.studentId._id,
        name: student.studentId.fullName,
        email: student.studentId.email,
        joinedAt: student.joinedAt
      })) : classInfo.students.length,
      studentsCount: classInfo.students.length,
      classCode: req.user.role === 'teacher' ? classInfo.classCode : undefined,
      codeExpiresAt: req.user.role === 'teacher' ? classInfo.codeExpiresAt : undefined,
      isCodeValid: req.user.role === 'teacher' ? classInfo.isCodeValid() : undefined,
      createdAt: classInfo.createdAt
    };

    res.json(formattedClass);
  } catch (error) {
    console.error('Get class details error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Join a class
app.post('/api/classes/:classId/join', authenticateToken, async (req, res) => {
  try {
    const { classId } = req.params;
    const userId = req.user.userId;
    
    console.log('Join class request:', { classId, userId, userRole: req.user.role });
    
    // Get user info
    const user = await User.findById(userId);
    if (!user) {
      console.log('User not found:', userId);
      return res.status(404).json({ message: 'User not found' });
    }
    
    console.log('User found:', { id: user._id, role: user.role, name: user.fullName });
    
    if (user.role !== 'student') {
      console.log('Access denied - not a student:', user.role);
      return res.status(403).json({ message: 'Access denied. Students only.' });
    }

    console.log('Join class successful for user:', user.fullName);
    // For now, just return success - you can add database logic later
    res.json({ message: 'Successfully joined the class' });
  } catch (error) {
    console.error('Join class error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Create notification endpoint
app.post('/api/notifications', authenticateToken, async (req, res) => {
  try {
    const { userId, title, message, type, relatedId, relatedModel } = req.body;
    
    if (!userId || !title || !message || !type) {
      return res.status(400).json({ message: 'userId, title, message, and type are required' });
    }
    
    const notification = await createNotification(userId, title, message, type, relatedId, relatedModel);
    
    res.status(201).json({
      message: 'Notification created successfully',
      notification
    });
  } catch (error) {
    console.error('Create notification error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Notification endpoints
app.get('/api/notifications', authenticateToken, async (req, res) => {
  try {
    const { userId, page = 1, limit = 20 } = req.query;
    const targetUserId = userId || req.user.userId;
    
    // Check permission
    if (targetUserId !== req.user.userId && req.user.role !== 'teacher') {
      return res.status(403).json({ message: 'Access denied' });
    }
    
    const skip = (page - 1) * limit;
    const notifications = await Notification.find({ userId: targetUserId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .populate('relatedId');
    
    const unreadCount = await Notification.countDocuments({ 
      userId: targetUserId, 
      isRead: false 
    });
    
    const total = await Notification.countDocuments({ userId: targetUserId });
    
    res.json({ 
      notifications, 
      unreadCount,
      pagination: {
        current: parseInt(page),
        total: Math.ceil(total / limit),
        count: total
      }
    });
  } catch (error) {
    console.error('Get notifications error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

app.post('/api/notifications/mark-read', authenticateToken, async (req, res) => {
  try {
    const { notificationIds } = req.body;
    
    if (!notificationIds || !Array.isArray(notificationIds)) {
      return res.status(400).json({ message: 'Notification IDs required' });
    }
    
    await Notification.updateMany(
      { 
        _id: { $in: notificationIds }, 
        userId: req.user.userId 
      },
      { 
        isRead: true, 
        readAt: new Date() 
      }
    );
    
    const unreadCount = await Notification.countDocuments({ 
      userId: req.user.userId, 
      isRead: false 
    });
    
    res.json({ message: 'Notifications marked as read', unreadCount });
  } catch (error) {
    console.error('Mark notifications read error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Mark single notification as read
app.post('/api/notifications/:id/mark-read', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    
    const notification = await Notification.findOneAndUpdate(
      { _id: id, userId: req.user.userId },
      { isRead: true, readAt: new Date() },
      { new: true }
    );
    
    if (!notification) {
      return res.status(404).json({ message: 'Notification not found' });
    }
    
    const unreadCount = await Notification.countDocuments({ 
      userId: req.user.userId, 
      isRead: false 
    });
    
    res.json({ message: 'Notification marked as read', unreadCount });
  } catch (error) {
    console.error('Mark notification read error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Results endpoints
app.get('/api/students/:id/results', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    
    // Check if requesting own results or if user is teacher/admin
    if (req.user.userId !== id && req.user.role === 'student') {
      return res.status(403).json({ message: 'Access denied' });
    }
    
    const results = await Result.find({ studentId: id }).sort({ subject: 1 });
    
    // Format results for frontend
    const formattedResults = results.map(result => ({
      subject: result.subject,
      assessments: result.assessments.map(assessment => ({
        title: assessment.title,
        marksObtained: assessment.marksObtained,
        totalMarks: assessment.totalMarks,
        date: assessment.date,
        type: assessment.type,
        percentage: Math.round((assessment.marksObtained / assessment.totalMarks) * 100)
      })),
      overallPercent: result.overallPercent
    }));
    
    res.json(formattedResults);
  } catch (error) {
    console.error('Get results error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get current student's results
app.get('/api/students/me/results', authenticateToken, async (req, res) => {
  try {
    const sampleResults = [
      {
        subject: 'Mathematics',
        assessments: [
          { title: 'Quiz 1', marksObtained: 85, totalMarks: 100, date: '2024-01-15', type: 'quiz' },
          { title: 'Assignment 1', marksObtained: 92, totalMarks: 100, date: '2024-01-20', type: 'assignment' }
        ],
        overallPercent: 88
      },
      {
        subject: 'Science',
        assessments: [
          { title: 'Lab Test', marksObtained: 78, totalMarks: 100, date: '2024-01-18', type: 'exam' },
          { title: 'Project', marksObtained: 95, totalMarks: 100, date: '2024-01-25', type: 'project' }
        ],
        overallPercent: 86
      }
    ];
    
    res.json(sampleResults);
  } catch (error) {
    console.error('Get results error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Helper function to create notifications
const createNotification = async (userId, title, message, type, relatedId = null, relatedModel = null) => {
  try {
    const notification = new Notification({
      userId,
      title,
      message,
      type,
      relatedId,
      relatedModel
    });
    await notification.save();
    
    // Get updated unread count
    const unreadCount = await Notification.countDocuments({ 
      userId, 
      isRead: false 
    });
    
    // Get user info to determine the correct room
    const user = await User.findById(userId);
    const userRoom = user?.role === 'student' ? `student_${userId}` : `teacher_${userId}`;
    
    // Emit real-time notification to specific user
    io.to(userRoom).emit('notification', {
      _id: notification._id,
      title: notification.title,
      message: notification.message,
      type: notification.type,
      createdAt: notification.createdAt,
      isRead: false,
      relatedId: notification.relatedId,
      relatedModel: notification.relatedModel,
      unreadCount
    });
    
    console.log(`Notification sent to ${userRoom}:`, notification.title);
    
    return notification;
  } catch (error) {
    console.error('Create notification error:', error);
  }
};

// Bulk create notifications for multiple users
const createBulkNotifications = async (userIds, title, message, type, relatedId = null, relatedModel = null) => {
  try {
    const notifications = userIds.map(userId => ({
      userId,
      title,
      message,
      type,
      relatedId,
      relatedModel
    }));
    
    const createdNotifications = await Notification.insertMany(notifications);
    
    // Send real-time notifications to all users
    for (const userId of userIds) {
      const unreadCount = await Notification.countDocuments({ 
        userId, 
        isRead: false 
      });
      
      const user = await User.findById(userId);
      const userRoom = user?.role === 'student' ? `student_${userId}` : `teacher_${userId}`;
      
      const notification = createdNotifications.find(n => n.userId.toString() === userId.toString());
      
      io.to(userRoom).emit('notification', {
        _id: notification._id,
        title: notification.title,
        message: notification.message,
        type: notification.type,
        createdAt: notification.createdAt,
        isRead: false,
        relatedId: notification.relatedId,
        relatedModel: notification.relatedModel,
        unreadCount
      });
    }
    
    return createdNotifications;
  } catch (error) {
    console.error('Create bulk notifications error:', error);
  }
};

// Error handling middleware for multer
app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'File too large. Maximum size is 10MB.' });
    }
    if (error.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ message: 'Too many files. Maximum is 5 files.' });
    }
  }
  if (error.message.includes('File type')) {
    return res.status(400).json({ message: error.message });
  }
  next(error);
});

// Check email availability endpoint
app.post('/api/check-email', authLimiter, async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: 'Email is required' });
    }

    const emailValidation = await validateEmail(email);
    
    if (emailValidation.isValid) {
      res.json({ 
        available: true, 
        message: 'Email is available' 
      });
    } else {
      res.json({ 
        available: false, 
        message: emailValidation.message 
      });
    }
  } catch (error) {
    console.error('Check email error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Test endpoint for debugging
app.get('/api/test', (req, res) => {
  res.json({ message: 'API is working', timestamp: new Date().toISOString() });
});

// Test authenticated endpoint
app.get('/api/test-auth', authenticateToken, (req, res) => {
  res.json({ 
    message: 'Authentication working', 
    user: req.user,
    timestamp: new Date().toISOString() 
  });
});

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`API endpoints available:`);
  console.log(`- GET /api/students/me - Student profile`);
  console.log(`- GET /api/students/me/timetable - Weekly timetable`);
  console.log(`- GET /api/students/me/next-class - Next upcoming class`);
  console.log(`- GET /api/classes - Available classes`);
  console.log(`- POST /api/classes - Create new class (teachers)`);
  console.log(`- POST /api/classes/:id/join - Join class`);
  console.log(`- POST /api/classes/join-with-code - Join class with code`);
  console.log(`- POST /api/classes/:classId/generate-code - Generate class code`);
  console.log(`- DELETE /api/classes/:classId/students/:studentId - Remove student`);
  console.log(`- GET /api/teacher/classes - Teacher's classes`);
  console.log(`- GET /api/teacher/all-students - All students for teacher`);
  console.log(`- GET /api/classes/:id/assignments - Class assignments`);
  console.log(`- POST /api/classes/:id/assignments/:assignmentId/submit - Submit assignment`);
});