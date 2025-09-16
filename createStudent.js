import mongoose from 'mongoose';
import dotenv from 'dotenv';
import connectDB from './config/database.js';
import User from './models/User.js';

dotenv.config();

const createStudent = async () => {
  try {
    await connectDB();
    
    // Check if student already exists
    let student = await User.findOne({ email: 'student@example.com' });
    if (student) {
      console.log('Student user already exists');
      console.log('Student ID:', student._id);
      process.exit(0);
    }

    // Create student user
    student = new User({
      fullName: 'John Doe',
      email: 'student@example.com',
      password: 'password123',
      role: 'student',
      isVerified: true,
      profile: {
        rollNo: 'STU001'
      }
    });

    await student.save();
    console.log('Created student user:', student.fullName);
    console.log('Email:', student.email);
    console.log('Student ID:', student._id);
    
    process.exit(0);
  } catch (error) {
    console.error('Error creating student:', error);
    process.exit(1);
  }
};

createStudent();