import mongoose from 'mongoose';
import dotenv from 'dotenv';
import connectDB from './config/database.js';
import Assignment from './models/Assignment.js';
import Class from './models/Class.js';
import User from './models/User.js';

dotenv.config();

const seedAssignments = async () => {
  try {
    await connectDB();
    console.log('Connected to MongoDB');

    // Clear existing assignments
    await Assignment.deleteMany({});
    console.log('Cleared existing assignments');

    // Get some classes and teachers
    const classes = await Class.find().populate('teacher');
    const teachers = await User.find({ role: 'teacher' });

    if (classes.length === 0 || teachers.length === 0) {
      console.log('No classes or teachers found. Please seed classes first.');
      process.exit(1);
    }

    const sampleAssignments = [
      {
        title: 'Mathematics Assignment 1',
        description: 'Solve the quadratic equations and show your work. Include graphs where applicable.',
        class: classes[0]._id,
        teacher: classes[0].teacher._id,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days from now
        files: [
          {
            url: 'http://localhost:5001/uploads/assignments/math-assignment-1.pdf',
            filename: 'math-assignment-1.pdf',
            originalName: 'Mathematics Assignment 1.pdf',
            size: 245760,
            mimetype: 'application/pdf'
          }
        ]
      },
      {
        title: 'Physics Lab Report',
        description: 'Complete the pendulum experiment and submit your lab report with observations and conclusions.',
        class: classes[0]._id,
        teacher: classes[0].teacher._id,
        dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000), // 5 days from now
        files: [
          {
            url: 'http://localhost:5001/uploads/assignments/physics-lab-template.docx',
            filename: 'physics-lab-template.docx',
            originalName: 'Physics Lab Report Template.docx',
            size: 156432,
            mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          }
        ]
      },
      {
        title: 'English Essay',
        description: 'Write a 1000-word essay on the theme of identity in modern literature. Use at least 3 sources.',
        class: classes.length > 1 ? classes[1]._id : classes[0]._id,
        teacher: classes.length > 1 ? classes[1].teacher._id : classes[0].teacher._id,
        dueDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000), // 10 days from now
        files: []
      },
      {
        title: 'Computer Science Project',
        description: 'Create a simple web application using HTML, CSS, and JavaScript. Include documentation.',
        class: classes.length > 2 ? classes[2]._id : classes[0]._id,
        teacher: classes.length > 2 ? classes[2].teacher._id : classes[0].teacher._id,
        dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000), // 14 days from now
        files: [
          {
            url: 'http://localhost:5001/uploads/assignments/project-requirements.txt',
            filename: 'project-requirements.txt',
            originalName: 'Project Requirements.txt',
            size: 2048,
            mimetype: 'text/plain'
          }
        ]
      },
      {
        title: 'History Research Paper',
        description: 'Research and write about the causes of World War I. Minimum 1500 words with proper citations.',
        class: classes[0]._id,
        teacher: classes[0].teacher._id,
        dueDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000), // 3 days from now (overdue soon)
        files: []
      }
    ];

    const createdAssignments = await Assignment.insertMany(sampleAssignments);
    console.log(`Created ${createdAssignments.length} assignments`);

    console.log('Assignment seeding completed successfully!');
    process.exit(0);
  } catch (error) {
    console.error('Error seeding assignments:', error);
    process.exit(1);
  }
};

seedAssignments();