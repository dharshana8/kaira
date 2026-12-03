import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { EMAIL_REGEX, User } from '../src/models/user.model.js';
import { validatePasswordStrength } from '../src/utils/validation.js';

dotenv.config();

/**
 * Creates the initial SUPER_ADMIN user if none exists.
 * Safe against repeated execution: never creates a duplicate SUPER_ADMIN.
 *
 * @param {{ name?: string, email?: string, password?: string }} input
 * @returns {Promise<{ created: boolean, message: string, user?: object }>}
 */
export async function seedSuperAdmin({ name, email, password }) {
  const existingSuperAdmin = await User.findOne({ role: 'SUPER_ADMIN' });
  if (existingSuperAdmin) {
    return {
      created: false,
      message: 'Super Admin already exists. Skipping creation.',
    };
  }

  if (!name || typeof name !== 'string' || !name.trim()) {
    throw new Error('Missing required environment variable: SUPER_ADMIN_NAME.');
  }
  if (!email || typeof email !== 'string' || !email.trim()) {
    throw new Error('Missing required environment variable: SUPER_ADMIN_EMAIL.');
  }
  if (!password || typeof password !== 'string') {
    throw new Error('Missing required environment variable: SUPER_ADMIN_PASSWORD.');
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (!EMAIL_REGEX.test(normalizedEmail)) {
    throw new Error('Invalid SUPER_ADMIN_EMAIL format.');
  }

  validatePasswordStrength(password);

  const existingEmail = await User.findOne({ email: normalizedEmail });
  if (existingEmail) {
    throw new Error('A user with SUPER_ADMIN_EMAIL already exists with a different role.');
  }

  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    password,
    role: 'SUPER_ADMIN',
    isActive: true,
  });

  return {
    created: true,
    message: 'Initial Super Admin created successfully.',
    user: user.toJSON(),
  };
}

async function runCli() {
  const mongodbUri = process.env.MONGODB_URI?.trim();
  if (!mongodbUri) {
    console.error('Error: Missing required environment variable: MONGODB_URI.');
    process.exit(1);
  }

  try {
    await connectDB(mongodbUri);
    const result = await seedSuperAdmin({
      name: process.env.SUPER_ADMIN_NAME,
      email: process.env.SUPER_ADMIN_EMAIL,
      password: process.env.SUPER_ADMIN_PASSWORD,
    });
    console.log(result.message);
    if (result.user) {
      console.log(`Super Admin email: ${result.user.email} (role: ${result.user.role})`);
    }
  } catch (error) {
    console.error(`Super Admin bootstrap failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await disconnectDB();
  }
}

const currentFilePath = fileURLToPath(import.meta.url);
const invokedFilePath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (currentFilePath === invokedFilePath) {
  runCli();
}
