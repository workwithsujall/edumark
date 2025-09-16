import mongoose from 'mongoose';
import dotenv from 'dotenv';
import connectDB from './config/database.js';
import Notification from './models/Notification.js';
import User from './models/User.js';
import Assignment from './models/Assignment.js';
import Class from './models/Class.js';

dotenv.config();

const seedNotifications = async () => {
  try {
    await connectDB();
    console.log('Connected to MongoDB');

    // Clear existing notifications
    await Notification.deleteMany({});
    console.log('Cleared existing notifications');

    // Get all students
    const students = await User.find({ role: 'student' });
    const assignments = await Assignment.find({});
    const classes = await Class.find({});

    console.log(`Found ${students.length} students, ${assignments.length} assignments, ${classes.length} classes`);

    if (students.length === 0) {
      console.log('No students found. Please create students first.');
      return;
    }

    const notificationTemplates = [
      {
        title: 'New Assignment Posted',
        message: 'A new assignment has been posted in {subject}. Due date: {date}',
        type: 'assignment'
      },
      {
        title: 'Class Schedule Updated',
        message: 'The schedule for {subject} has been updated. Please check your timetable.',
        type: 'class'
      },
      {
        title: 'Assignment Due Soon',
        message: 'Your assignment "{title}" is due in 2 days. Don\'t forget to submit!',
        type: 'assignment'
      },
      {
        title: 'Grade Published',
        message: 'Your grade for {subject} assignment has been published. Check your results.',
        type: 'grade'
      },
      {
        title: 'Class Reminder',
        message: 'Your {subject} class starts in 30 minutes. Join now!',
        type: 'class'
      },
      {
        title: 'Welcome to EduMark',
        message: 'Welcome to your student dashboard! Explore your classes and assignments.',
        type: 'general'
      }
    ];

    const subjects = ['Mathematics', 'Physics', 'Chemistry', 'Biology', 'English', 'Computer Science'];

    for (const student of students) {
      console.log(`Creating notifications for student: ${student.fullName}`);
      
      // Create 5-10 notifications per student
      const numNotifications = Math.floor(Math.random() * 6) + 5;
      
      for (let i = 0; i < numNotifications; i++) {
        const template = notificationTemplates[Math.floor(Math.random() * notificationTemplates.length)];
        const subject = subjects[Math.floor(Math.random() * subjects.length)];
        
        let message = template.message
          .replace('{subject}', subject)
          .replace('{date}', new Date(Date.now() + Math.random() * 7 * 24 * 60 * 60 * 1000).toLocaleDateString())
          .replace('{title}', `Assignment ${Math.floor(Math.random() * 10) + 1}`);

        let relatedId = null;
        let relatedModel = null;

        // Assign related items based on type
        if (template.type === 'assignment' && assignments.length > 0) {
          const randomAssignment = assignments[Math.floor(Math.random() * assignments.length)];
          relatedId = randomAssignment._id;
          relatedModel = 'Assignment';
        } else if (template.type === 'class' && classes.length > 0) {
          const randomClass = classes[Math.floor(Math.random() * classes.length)];
          relatedId = randomClass._id;
          relatedModel = 'Class';
        }

        const notification = new Notification({
          userId: student._id,
          title: template.title,
          message,
          type: template.type,
          relatedId,
          relatedModel,
          isRead: Math.random() > 0.6, // 40% chance of being read
          createdAt: new Date(Date.now() - Math.random() * 7 * 24 * 60 * 60 * 1000) // Random date within last 7 days
        });

        if (notification.isRead) {
          notification.readAt = new Date(notification.createdAt.getTime() + Math.random() * 24 * 60 * 60 * 1000);
        }

        await notification.save();
      }
      
      console.log(`Created ${numNotifications} notifications for ${student.fullName}`);
    }

    console.log('Notifications seeded successfully!');
    process.exit(0);
  } catch (error) {
    console.error('Error seeding notifications:', error);
    process.exit(1);
  }
};

seedNotifications();