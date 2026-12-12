// Fixed lists used by the forms. There are NO sample students or accounts here:
// every student, chat and picture comes from the database.
const DEPARTMENTS = ["Computer Science", "Software Engineering", "Artificial Intelligence", "Electrical Engineering",
  "Mechanical Engineering", "Civil Engineering", "Business Administration"];

// NUTECH student ID comes from the email: f25610059@nutech.edu.pk -> F25610059
const studentIdFrom = email => {
  const name = email.split("@")[0];
  return /^[a-z]+\d+$/i.test(name) ? name.toUpperCase() : "";
};