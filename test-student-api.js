import mongoose from 'mongoose';
import User from './models/User.js';
import Class from './models/Class.js';
import StudentAttendance from './models/StudentAttendance.js';
import dotenv from 'dotenv';

dotenv.config();

const testStudentAPI = async () => {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connected to MongoDB');

    // Find a student user
    const student = await User.findOne({ role: 'student' });
    if (!student) {
      console.log('No student found. Creating a test student...');
      
      const testStudent = new User({
        fullName: 'Test Student',
        email: 'test.student@example.com',
        password: 'password123',
        role: 'student',
        isVerified: true
      });
      
      await testStudent.save();
      console.log('Test student created:', testStudent.fullName);
      
      // Test the getStudentStats function
      const stats = await StudentAttendance.getStudentStats(testStudent._id);
      console.log('Student stats:', stats);
      
      return;
    }

    console.log('Found student:', student.fullName);

    // Test the getStudentStats function
    console.log('Testing StudentAttendance.getStudentStats...');
    const stats = await StudentAttendance.getStudentStats(student._id);
    console.log('Student stats:', stats);

    // Test finding enrolled classes
    console.log('Testing enrolled classes...');
    const enrolledClasses = await Class.find({ 
      'students.studentId': student._id 
    }).populate('teacher', 'fullName');
    console.log('Enrolled classes:', enrolledClasses.length);

    // Test the complete student data structure
    const studentData = {
      _id: student._id,
      name: student.fullName,
      email: student.email,
      roll: student.profile?.rollNo || 'N/A',
      stats: {
        totalClasses: stats.totalClasses || 0,
        attended: stats.presentCount || 0,
        late: stats.lateCount || 0,
        absent: stats.absentCount || 0,
        attendancePercent: stats.attendancePercent || 0
      },
      subjects: enrolledClasses.map(cls => ({
        _id: cls._id,
        name: cls.subject,
        title: cls.title,
        teacher: cls.teacher?.fullName || 'Unknown Teacher',
        schedule: cls.schedule,
        isJoined: true
      })),
      enrolledClasses: enrolledClasses.length
    };

    console.log('Complete student data structure:');
    console.log(JSON.stringify(studentData, null, 2));

  } catch (error) {
    console.error('Test error:', error);
    console.error('Error details:', error.message);
    console.error('Stack trace:', error.stack);
  } finally {
    await mongoose.connection.close();
    console.log('Database connection closed');
  }
};

testStudentAPI();