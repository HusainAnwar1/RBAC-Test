import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database("rbac.db");

// Initialize Database Schema
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    status TEXT DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    description TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    description TEXT,
    permissions TEXT, -- JSON string of permissions
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    url TEXT,
    description TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS user_groups (
    user_id INTEGER,
    group_id INTEGER,
    PRIMARY KEY (user_id, group_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS assignments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_type TEXT NOT NULL, -- 'user' or 'group'
    subject_id INTEGER NOT NULL,
    app_id INTEGER NOT NULL,
    role_id INTEGER NOT NULL,
    assigned_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (app_id) REFERENCES applications(id) ON DELETE CASCADE,
    FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
  );
`);

// Seed initial data if empty
const userCount = db.prepare("SELECT COUNT(*) as count FROM users").get() as { count: number };
if (userCount.count === 0) {
  db.prepare("INSERT INTO users (name, email) VALUES (?, ?)").run("Admin User", "admin@enterprise.com");
  db.prepare("INSERT INTO roles (name, description, permissions) VALUES (?, ?, ?)").run(
    "Super Admin", 
    "Full access to all systems", 
    JSON.stringify(["read", "write", "delete", "admin"])
  );
  db.prepare("INSERT INTO applications (name, url, description) VALUES (?, ?, ?)").run(
    "HR Portal",
    "https://hr.enterprise.com",
    "Human Resources Management System"
  );
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Routes
  
  // Users
  app.get("/api/users", (req, res) => {
    const users = db.prepare("SELECT * FROM users").all();
    res.json(users);
  });

  app.post("/api/users", (req, res) => {
    const { name, email } = req.body;
    try {
      const info = db.prepare("INSERT INTO users (name, email) VALUES (?, ?)").run(name, email);
      res.json({ id: info.lastInsertRowid, name, email });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  // Groups
  app.get("/api/groups", (req, res) => {
    const groups = db.prepare("SELECT * FROM groups").all();
    res.json(groups);
  });

  app.post("/api/groups", (req, res) => {
    const { name, description } = req.body;
    try {
      const info = db.prepare("INSERT INTO groups (name, description) VALUES (?, ?)").run(name, description);
      res.json({ id: info.lastInsertRowid, name, description });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  // Roles
  app.get("/api/roles", (req, res) => {
    const roles = db.prepare("SELECT * FROM roles").all();
    res.json(roles.map((r: any) => ({ ...r, permissions: JSON.parse(r.permissions || "[]") })));
  });

  // Applications
  app.get("/api/applications", (req, res) => {
    const apps = db.prepare("SELECT * FROM applications").all();
    res.json(apps);
  });

  app.post("/api/roles", (req, res) => {
    const { name, description, permissions } = req.body;
    try {
      const info = db.prepare("INSERT INTO roles (name, description, permissions) VALUES (?, ?, ?)").run(
        name, 
        description, 
        JSON.stringify(permissions)
      );
      res.json({ id: info.lastInsertRowid, name, description, permissions });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  app.post("/api/applications", (req, res) => {
    const { name, url, description } = req.body;
    try {
      const info = db.prepare("INSERT INTO applications (name, url, description) VALUES (?, ?, ?)").run(
        name, 
        url, 
        description
      );
      res.json({ id: info.lastInsertRowid, name, url, description });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  // Assignments
  app.get("/api/assignments", (req, res) => {
    const query = `
      SELECT a.*, 
             r.name as role_name, 
             app.name as app_name,
             CASE 
               WHEN a.subject_type = 'user' THEN u.name 
               WHEN a.subject_type = 'group' THEN g.name 
             END as subject_name
      FROM assignments a
      JOIN roles r ON a.role_id = r.id
      JOIN applications app ON a.app_id = app.id
      LEFT JOIN users u ON a.subject_type = 'user' AND a.subject_id = u.id
      LEFT JOIN groups g ON a.subject_type = 'group' AND a.subject_id = g.id
    `;
    const assignments = db.prepare(query).all();
    res.json(assignments);
  });

  app.post("/api/assignments", (req, res) => {
    const { subject_type, subject_id, app_id, role_id } = req.body;
    try {
      const info = db.prepare(
        "INSERT INTO assignments (subject_type, subject_id, app_id, role_id) VALUES (?, ?, ?, ?)"
      ).run(subject_type, subject_id, app_id, role_id);
      res.json({ id: info.lastInsertRowid });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  app.delete("/api/assignments/:id", (req, res) => {
    const { id } = req.params;
    try {
      db.prepare("DELETE FROM assignments WHERE id = ?").run(id);
      res.json({ success: true });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
