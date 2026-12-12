// Only your two Supabase test accounts. The NUChat IDs are demo values until the backend creates real ones.
const DEPARTMENTS = ["Computer Science", "Software Engineering", "Artificial Intelligence", "Electrical Engineering",
  "Mechanical Engineering", "Civil Engineering", "Business Administration"];

const account = (n, id) => ({ id, email: `nuchat.test${n}@nutech.edu.pk`, name: `Test Student ${n}`, sid: `TEST-00${n}`,
  dept: "Computer Science", batch: "2024", bio: "", birthdate: "", photo: "", online: false, lastSeen: "",
  privacy: { photo: "everyone", bio: "everyone", birthdate: "contacts", online: "everyone", lastSeen: "contacts" } });
const STUDENTS = [account(1, "5839201746"), account(2, "9042716385")];
const studentById = id => STUDENTS.find(s => s.id === id);
const DEFAULT_CONTACT_IDS = [];

// NUTECH student ID comes from the email: f25610059@nutech.edu.pk -> F25610059
const studentIdFrom = email => {
  const name = email.split("@")[0];
  return /^[a-z]+\d+$/i.test(name) ? name.toUpperCase() : "";
};

function randomDemoId() {
  let id;
  do {
    id = String(1e9 + crypto.getRandomValues(new Uint32Array(1))[0] % 9e9);
  } while (studentById(id));
  return id;
}
