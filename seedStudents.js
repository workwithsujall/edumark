import mongoose from 'mongoose';
import Student from './models/Student.js';
import dotenv from 'dotenv';

dotenv.config();

const sampleStudents = [
  {
    rollNo: '001',
    name: 'John Smith',
    email: 'john.smith@example.com',
    classId: 'default',
    phone: '+1234567890',
    address: '123 Main St, City',
    parentContact: '+1234567891'
  },
  {
    rollNo: '002',
    name: 'Emma Johnson',
    email: 'emma.johnson@example.com',
    classId: 'default',
    phone: '+1234567892',
    address: '456 Oak Ave, City',
    parentContact: '+1234567893'
  },
  {
    rollNo: '003',
    name: 'Michael Brown',
    email: 'michael.brown@example.com',
    classId: 'default',
    phone: '+1234567894',
    address: '789 Pine St, City',
    parentContact: '+1234567895'
  },
  {
    rollNo: '004',
    name: 'Sarah Davis',
    email: 'sarah.davis@example.com',
    classId: 'default',
    phone: '+1234567896',
    address: '321 Elm St, City',
    parentContact: '+1234567897'
  },
  {
    rollNo: '005',
    name: 'David Wilson',
    email: 'david.wilson@example.com',
    classId: 'default',
    phone: '+1234567898',
    address: '654 Maple Ave, City',
    parentContact: '+1234567899'
  },
  {
    rollNo: '006',
    name: 'Lisa Anderson',
    email: 'lisa.anderson@example.com',
    classId: 'default',
    phone: '+1234567800',
    address: '987 Cedar St, City',
    parentContact: '+1234567801'
  },
  {
    rollNo: '007',
    name: 'James Taylor',
    email: 'james.taylor@example.com',
    classId: 'default',
    phone: '+1234567802',
    address: '147 Birch Ave, City',
    parentContact: '+1234567803'
  },
  {
    rollNo: '008',
    name: 'Maria Garcia',
    email: 'maria.garcia@example.com',
    classId: 'default',
    phone: '+1234567804',
    address: '258 Spruce St, City',
    parentContact: '+1234567805'
  }
];

const seedStudents = async () => {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/edumark');
    console.log('Connected to MongoDB');

    // Clear existing students (optional)
    await Student.deleteMany({});
    console.log('Cleared existing students');

    // Insert sample students
    const students = await Student.insertMany(sampleStudents);
    console.log(`Inserted ${students.length} students successfully`);

    // Display inserted students
    students.forEach(student => {
      console.log(`- ${student.rollNo}: ${student.name}`);
    });

  } catch (error) {
    console.error('Error seeding students:', error);
  } finally {
    await mongoose.connection.close();
    console.log('Database connection closed');
  }
};

seedStudents();