import { loadEnv } from './src/config/env.js';
import { connectDB, disconnectDB } from './src/config/db.js';
import { createApp } from './src/app.js';

async function startServer() {
  try {
    const env = loadEnv();
    await connectDB(env.mongodbUri);
    console.log('MongoDB connected successfully.');

    const app = createApp({
      corsOrigin: env.corsOrigin,
      jwtSecret: env.jwtSecret,
      jwtExpiresIn: env.jwtExpiresIn,
      googleClientId: env.googleClientId,
      googleClientSecret: env.googleClientSecret,
      googleRedirectUri: env.googleRedirectUri,
      googleAllowedDomains: env.googleAllowedDomains,
      geminiApiKey: env.geminiApiKey,
      geminiModel: env.geminiModel,
      mlServiceUrl: env.mlServiceUrl,
    });

    const server = app.listen(env.port, () => {
      console.log(`Kottravai Backend listening on port ${env.port} (${env.nodeEnv})`);
    });

    const shutdown = async (signal) => {
      console.log(`Received ${signal}. Shutting down gracefully...`);
      server.close(async () => {
        await disconnectDB();
        process.exit(0);
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (error) {
    console.error(`Failed to start server: ${error.message}`);
    process.exit(1);
  }
}

startServer();
