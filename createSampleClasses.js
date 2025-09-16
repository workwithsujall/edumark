import mongoose from 'mongoose';
import User from './models/User.js';
import Class from './models/Class.js';
import dotenv from 'dotenv';

dotenv.config();

const createSampleClasses = async () => {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connected to MongoDB');

    // Find a teacher user
    const teacher = await User.findOne({ role: 'teacher' });
    if (!teacher) {
      console.log('No teacher found. Please create a teacher user first.');
      return;
    }

    // Find student users
    const students = await User.find({ role: 'student' }).limit(5);
    if (students.length === 0) {
      console.log('No students found. Please create student users first.');
      return;
    }

    // Clear existing classes
    await Class.deleteMany({});
    console.log('Cleared existing classes');

    // Create sample classes
    const sampleClasses = [
      {
        title: 'Mathematics 101',
        subject: 'Mathematics',
        description: 'Basic mathematics course',
        teacher: teacher._id,
        schedule: {
          start: new Date(Date.now() + 60 * 60 * 1000), // 1 hour from now
          end: new Date(Date.now() + 2 * 60 * 60 * 1000) // 2 hours from now
        },
        students: students.slice(0, 3).map(student => ({
          studentId: student._id,
          name: student.fullName,
          joinedAt: new Date()
        }))
      },
      {
        title: 'Science Lab',
        subject: 'Science',
        description: 'Hands-on science experiments',
        teacher: teacher._id,
        schedule: {
          start: new Date(Date.now() + 3 * 60 * 60 * 1000), // 3 hours from now
          end: new Date(Date.now() + 4 * 60 * 60 * 1000) // 4 hours from now
        },
        students: students.slice(1, 4).map(student => ({
          studentId: student._id,
          name: student.fullName,
          joinedAt: new Date()
        }))
      },
      {
        title: 'English Literature',
        subject: 'English',
        description: 'Classic literature analysis',
        teacher: teacher._id,
        schedule: {
          start: new Date(Date.now() + 24 * 60 * 60 * 1000), // Tomorrow
          end: new Date(Date.now() + 25 * 60 * 60 * 1000) // Tomorrow + 1 hour
        },
        students: students.slice(0, 5).map(student => ({
          studentId: student._id,
          name: student.fullName,
          joinedAt: new Date()
        }))
      }
    ];

    // Insert sample classes
    const classes = await Class.insertMany(sampleClasses);
    console.log(`Created ${classes.length} classes successfully`);

    // Display created classes
    classes.forEach(cls => {
      console.log(`- ${cls.title} (${cls.subject}) - ${cls.students.length} students enrolled`);
    });

  } catch (error) {
    console.error('Error creating sample classes:', error);
  } finally {
    await mongoose.connection.close();
    console.log('Database connection closed');
  }
};

createSampleClasses();