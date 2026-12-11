import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { migrateAttendanceCorrectionIndex } from '../src/migrations/attendanceCorrectionIndex.migration.js';

dotenv.config();

async function runCli() {
  const mongodbUri = process.env.MONGODB_URI?.trim();
  if (!mongodbUri) {
    console.error('Error: Missing required environment variable: MONGODB_URI.');
    process.exitCode = 1;
    return;
  }

  try {
    await connectDB(mongodbUri);
    const result = await migrateAttendanceCorrectionIndex();
    console.log(
      result.changed
        ? `Recreated ${result.indexName} with the current active-correction filter.`
        : `${result.indexName} already matches the current schema.`
    );
  } catch (error) {
    console.error(`Attendance correction index migration failed: ${error.message}`);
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
