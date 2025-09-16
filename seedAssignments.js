import mongoose from 'mongoose';
import dotenv from 'dotenv';
import Assignment from './models/Assignment.js';
import Class from './models/Class.js';
import User from './models/User.js';

dotenv.config();

const seedAssignments = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/edumark');
    console.log('Connected to MongoDB');

    // Clear existing assignments
    await Assignment.deleteMany({});
    console.log('Cleared existing assignments');

    // Get some classes and teachers
    const classes = await Class.find().populate('teacher');
    const teachers = await User.find({ role: 'teacher' });

    if (classes.length === 0 || teachers.length === 0) {
      console.log('No classes or teachers found. Please seed classes first.');
      return;
    }

    const assignments = [];

    // Create assignments for each class
    for (const classDoc of classes) {
      const teacher = classDoc.teacher;
      
      // Create 2-3 assignments per class
      const assignmentTitles = [
        `${classDoc.subject} Assignment 1`,
        `${classDoc.subject} Quiz 1`,
        `${classDoc.subject} Project`
      ];

      for (let i = 0; i < assignmentTitles.length; i++) {
        const dueDate = new Date();
        dueDate.setDate(dueDate.getDate() + (i + 1) * 7); // Due in 1, 2, 3 weeks

        assignments.push({
          title: assignmentTitles[i],
          description: `Complete the ${assignmentTitles[i].toLowerCase()} and submit before the due date.`,
          class: classDoc._id,
          teacher: teacher._id,
          dueDate,
          submissions: []
        });
      }
    }

    await Assignment.insertMany(assignments);
    console.log(`Created ${assignments.length} assignments`);

    console.log('Assignment seeding completed successfully!');
  } catch (error) {
    console.error('Error seeding assignments:', error);
  } finally {
    await mongoose.disconnect();
  }
};

seedAssignments();