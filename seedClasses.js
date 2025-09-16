import mongoose from 'mongoose';
import dotenv from 'dotenv';
import connectDB from './config/database.js';
import Class from './models/Class.js';
import User from './models/User.js';
import Assignment from './models/Assignment.js';

dotenv.config();

const seedClasses = async () => {
  try {
    await connectDB();
    
    // Find a teacher user (or create one)
    let teacher = await User.findOne({ role: 'teacher' });
    if (!teacher) {
      teacher = new User({
        fullName: 'Dr. John Smith',
        email: 'teacher@example.com',
        password: 'password123',
        role: 'teacher',
        isVerified: true
      });
      await teacher.save();
      console.log('Created teacher user');
    }

    // Clear existing classes
    await Class.deleteMany({});
    await Assignment.deleteMany({});

    // Create sample classes
    const classes = [
      {
        title: 'Mathematics 101',
        subject: 'Mathematics',
        teacher: teacher._id,
        schedule: {
          start: new Date(Date.now() + 24 * 60 * 60 * 1000), // Tomorrow
          end: new Date(Date.now() + 24 * 60 * 60 * 1000 + 2 * 60 * 60 * 1000) // 2 hours later
        },
        link: 'https://meet.google.com/math101',
        students: [], // Will be populated when students join
        isActive: true
      },
      {
        title: 'Physics 201',
        subject: 'Physics',
        teacher: teacher._id,
        schedule: {
          start: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000), // Day after tomorrow
          end: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000 + 90 * 60 * 1000) // 1.5 hours later
        },
        link: 'https://meet.google.com/physics201',
        students: [],
        isActive: true
      },
      {
        title: 'Chemistry 101',
        subject: 'Chemistry',
        teacher: teacher._id,
        schedule: {
          start: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000), // 3 days from now
          end: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000 + 2 * 60 * 60 * 1000) // 2 hours later
        },
        link: 'https://meet.google.com/chem101',
        students: [],
        isActive: true
      },
      {
        title: 'Computer Science 301',
        subject: 'Computer Science',
        teacher: teacher._id,
        schedule: {
          start: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000), // 4 days from now
          end: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000 + 3 * 60 * 60 * 1000) // 3 hours later
        },
        link: 'https://meet.google.com/cs301',
        students: [],
        isActive: true
      }
    ];

    const createdClasses = await Class.insertMany(classes);
    console.log(`Created ${createdClasses.length} classes`);

    // Create sample assignments
    const assignments = [
      {
        title: 'Algebra Homework',
        class: createdClasses[0]._id,
        teacher: teacher._id,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 1 week from now
        submissions: []
      },
      {
        title: 'Physics Lab Report',
        class: createdClasses[1]._id,
        teacher: teacher._id,
        dueDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000), // 10 days from now
        submissions: []
      },
      {
        title: 'Chemistry Experiment',
        class: createdClasses[2]._id,
        teacher: teacher._id,
        dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000), // 5 days from now
        submissions: []
      }
    ];

    const createdAssignments = await Assignment.insertMany(assignments);
    console.log(`Created ${createdAssignments.length} assignments`);

    console.log('Database seeded successfully!');
    process.exit(0);
  } catch (error) {
    console.error('Error seeding database:', error);
    process.exit(1);
  }
};

seedClasses();