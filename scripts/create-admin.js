const readline = require('node:readline/promises');
const { stdin, stdout } = require('node:process');
const bcrypt = require('bcryptjs');
const db = require('../server/db');
async function main() {
    const rl = readline.createInterface({ input: stdin, output: stdout });
    try {
        console.log('\nCreate a separate administrator account.');
        const fullName = (await rl.question('Administrator name: ')).trim();
        const email = (await rl.question('Administrator email: ')).trim().toLowerCase();
        const password = await rl.question('New password (minimum 12 characters): ');
        if (!fullName || !/^\S+@\S+\.\S+$/.test(email) || password.length < 12) {
            throw new Error('Enter a name, valid email, and password of at least 12 characters.');
        }
        const existing = db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(email);
        if (existing) {
            throw new Error('This email already belongs to an account. Choose a different email so donor and admin accounts stay separate.');
        }
        const adminRole = db.prepare("SELECT id FROM roles WHERE name = 'admin'").get();
        if (!adminRole)
            throw new Error('Admin role is missing from the roles table.');
        const hash = bcrypt.hashSync(password, 12);
        const create = db.transaction(() => {
            const result = db.prepare('INSERT INTO users(full_name, email, password_hash, preferred_language) VALUES (?, ?, ?, ?)').run(fullName, email, hash, 'ar');
            db.prepare('INSERT INTO user_roles(user_id, role_id) VALUES (?, ?)').run(result.lastInsertRowid, adminRole.id);
            return result.lastInsertRowid;
        });
        const id = create();
        console.log(`\nAdministrator created successfully. User ID: ${id}`);
        console.log(`Email: ${email}`);
        console.log('Keep the password private; it is stored as a bcrypt hash.');
    }
    finally {
        rl.close();
        db.close();
    }
}
main().catch((error) => {
    console.error(`\nCould not create administrator: ${error.message}`);
    process.exitCode = 1;
});

