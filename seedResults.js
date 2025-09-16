import mongoose from 'mongoose';
import dotenv from 'dotenv';
import connectDB from './config/database.js';
import Result from './models/Result.js';
import User from './models/User.js';

dotenv.config();

const seedResults = async () => {
  try {
    await connectDB();
    
    // Find a student user
    const student = await User.findOne({ role: 'student' });
    if (!student) {
      console.log('No student found. Please create a student first.');
      return;
    }
    
    console.log(`Creating results for student: ${student.fullName}`);
    
    // Clear existing results for this student
    await Result.deleteMany({ studentId: student._id });
    
    const sampleResults = [
      {
        studentId: student._id,
        subject: 'Mathematics',
        assessments: [
          {
            title: 'Algebra Quiz',
            marksObtained: 85,
            totalMarks: 100,
            date: new Date('2024-01-15'),
            type: 'quiz'
          },
          {
            title: 'Geometry Assignment',
            marksObtained: 92,
            totalMarks: 100,
            date: new Date('2024-01-20'),
            type: 'assignment'
          },
          {
            title: 'Mid-term Exam',
            marksObtained: 78,
            totalMarks: 100,
            date: new Date('2024-02-01'),
            type: 'exam'
          }
        ]
      },
      {
        studentId: student._id,
        subject: 'Physics',
        assessments: [
          {
            title: 'Mechanics Lab',
            marksObtained: 88,
            totalMarks: 100,
            date: new Date('2024-01-18'),
            type: 'project'
          },
          {
            title: 'Optics Quiz',
            marksObtained: 75,
            totalMarks: 100,
            date: new Date('2024-01-25'),
            type: 'quiz'
          },
          {
            title: 'Thermodynamics Assignment',
            marksObtained: 90,
            totalMarks: 100,
            date: new Date('2024-02-05'),
            type: 'assignment'
          }
        ]
      },
      {
        studentId: student._id,
        subject: 'Chemistry',
        assessments: [
          {
            title: 'Organic Chemistry Quiz',
            marksObtained: 82,
            totalMarks: 100,
            date: new Date('2024-01-22'),
            type: 'quiz'
          },
          {
            title: 'Lab Report',
            marksObtained: 95,
            totalMarks: 100,
            date: new Date('2024-01-28'),
            type: 'project'
          }
        ]
      }
    ];
    
    await Result.insertMany(sampleResults);
    console.log('Sample results created successfully!');
    
    // Display created results
    const createdResults = await Result.find({ studentId: student._id });
    createdResults.forEach(result => {
      console.log(`${result.subject}: ${result.overallPercent}% (${result.assessments.length} assessments)`);
    });
    
  } catch (error) {
    console.error('Error seeding results:', error);
  } finally {
    mongoose.connection.close();
  }
};

seedResults();