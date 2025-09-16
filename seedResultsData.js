import mongoose from 'mongoose';
import dotenv from 'dotenv';
import connectDB from './config/database.js';
import Result from './models/Result.js';
import User from './models/User.js';

dotenv.config();

const seedResults = async () => {
  try {
    await connectDB();
    console.log('Connected to MongoDB');

    // Clear existing results
    await Result.deleteMany({});
    console.log('Cleared existing results');

    // Get all students
    const students = await User.find({ role: 'student' });
    console.log(`Found ${students.length} students`);

    if (students.length === 0) {
      console.log('No students found. Please create students first.');
      return;
    }

    const subjects = ['Mathematics', 'Physics', 'Chemistry', 'Biology', 'English', 'Computer Science'];
    
    const assessmentTypes = ['assignment', 'quiz', 'exam', 'project'];

    for (const student of students) {
      console.log(`Creating results for student: ${student.fullName}`);
      
      for (const subject of subjects) {
        const assessments = [];
        const numAssessments = Math.floor(Math.random() * 5) + 3; // 3-7 assessments per subject
        
        for (let i = 0; i < numAssessments; i++) {
          const totalMarks = [20, 25, 50, 100][Math.floor(Math.random() * 4)];
          const marksObtained = Math.floor(Math.random() * totalMarks * 0.4) + Math.floor(totalMarks * 0.6); // 60-100% range
          
          assessments.push({
            title: `${assessmentTypes[Math.floor(Math.random() * assessmentTypes.length)].charAt(0).toUpperCase() + assessmentTypes[Math.floor(Math.random() * assessmentTypes.length)].slice(1)} ${i + 1}`,
            marksObtained,
            totalMarks,
            date: new Date(Date.now() - Math.random() * 90 * 24 * 60 * 60 * 1000), // Random date within last 90 days
            type: assessmentTypes[Math.floor(Math.random() * assessmentTypes.length)]
          });
        }

        const result = new Result({
          studentId: student._id,
          subject,
          assessments
        });

        await result.save();
        console.log(`Created result for ${student.fullName} - ${subject}: ${result.overallPercent}%`);
      }
    }

    console.log('Results seeded successfully!');
    process.exit(0);
  } catch (error) {
    console.error('Error seeding results:', error);
    process.exit(1);
  }
};

seedResults();