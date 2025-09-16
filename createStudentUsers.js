import mongoose from 'mongoose';
import User from './models/User.js';
import dotenv from 'dotenv';

dotenv.config();

const sampleStudentUsers = [
  {
    fullName: 'John Smith',
    email: 'john.smith@student.com',
    password: 'password123',
    role: 'student',
    isVerified: true,
    profile: {
      rollNo: '001',
      phone: '+1234567890',
      address: {
        street: '123 Main St',
        city: 'Springfield',
        state: 'IL',
        zipCode: '62701',
        country: 'USA'
      }
    }
  },
  {
    fullName: 'Emma Johnson',
    email: 'emma.johnson@student.com',
    password: 'password123',
    role: 'student',
    isVerified: true,
    profile: {
      rollNo: '002',
      phone: '+1234567892',
      address: {
        street: '456 Oak Ave',
        city: 'Springfield',
        state: 'IL',
        zipCode: '62702',
        country: 'USA'
      }
    }
  },
  {
    fullName: 'Michael Brown',
    email: 'michael.brown@student.com',
    password: 'password123',
    role: 'student',
    isVerified: true,
    profile: {
      rollNo: '003',
      phone: '+1234567894',
      address: {
        street: '789 Pine St',
        city: 'Springfield',
        state: 'IL',
        zipCode: '62703',
        country: 'USA'
      }
    }
  },
  {
    fullName: 'Sarah Davis',
    email: 'sarah.davis@student.com',
    password: 'password123',
    role: 'student',
    isVerified: true,
    profile: {
      rollNo: '004',
      phone: '+1234567896',
      address: {
        street: '321 Elm St',
        city: 'Springfield',
        state: 'IL',
        zipCode: '62704',
        country: 'USA'
      }
    }
  },
  {
    fullName: 'David Wilson',
    email: 'david.wilson@student.com',
    password: 'password123',
    role: 'student',
    isVerified: true,
    profile: {
      rollNo: '005',
      phone: '+1234567898',
      address: {
        street: '654 Maple Ave',
        city: 'Springfield',
        state: 'IL',
        zipCode: '62705',
        country: 'USA'
      }
    }
  }
];

const createStudentUsers = async () => {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connected to MongoDB');

    // Clear existing student users (optional)
    await User.deleteMany({ role: 'student' });
    console.log('Cleared existing student users');

    // Insert sample student users
    const students = await User.insertMany(sampleStudentUsers);
    console.log(`Created ${students.length} student users successfully`);

    // Display created students
    students.forEach(student => {
      console.log(`- ${student.profile.rollNo}: ${student.fullName} (${student.email})`);
    });

  } catch (error) {
    console.error('Error creating student users:', error);
  } finally {
    await mongoose.connection.close();
    console.log('Database connection closed');
  }
};

createStudentUsers();