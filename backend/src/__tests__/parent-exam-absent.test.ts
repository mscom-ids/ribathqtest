import assert from 'node:assert/strict';
import { groupExamRows } from '../controllers/parent.controller';

function runTests() {
  const exams = groupExamRows([
    {
      exam_id: 'exam-1',
      exam_title: 'Second Term Exam',
      department: 'School',
      start_date: '2026-12-01',
      subject_id: 'sub-1',
      subject: 'English',
      marks_obtained: 28,
      max_marks: 30,
      min_marks: 10,
      is_absent: false,
      remarks: '',
      configured_subjects: [],
    },
    {
      exam_id: 'exam-1',
      exam_title: 'Second Term Exam',
      department: 'School',
      start_date: '2026-12-01',
      subject_id: 'sub-2',
      subject: 'Mathematics',
      marks_obtained: 0,
      max_marks: 30,
      min_marks: 0, // Even when min_marks is 0, absent must fail the exam
      is_absent: true,
      remarks: 'Absent',
      configured_subjects: [],
    },
  ]);

  assert.equal(exams.length, 1);
  assert.equal(exams[0].grade, 'F');
  assert.equal(exams[0].subjects.length, 2);
  assert.equal(exams[0].subjects[0].is_absent, false);
  assert.equal(exams[0].subjects[0].marks_obtained, 28);
  assert.equal(exams[0].subjects[1].is_absent, true);
  assert.equal(exams[0].subjects[1].marks_obtained, 0);
  assert.equal(exams[0].subjects[1].percentage, 0);

  console.log('parent-exam-absent.test.ts: All tests passed!');
}

runTests();
