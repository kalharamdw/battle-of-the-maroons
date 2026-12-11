import mongoose from 'mongoose';

// Disable query buffering so Mongoose operations fail fast to localStore instead of hanging for 10s
mongoose.set('bufferCommands', false);

let hasLoggedStatus = false;
let connectPromise = null;

export async function connectDB() {
  if (isDbConnected()) return true;
  if (connectPromise) return connectPromise;

  let uri = process.env.MONGODB_URI;

  if (process.env.USE_LOCAL_DB === 'true') {
    if (!hasLoggedStatus) {
      console.log('📦 USE_LOCAL_DB=true is set. Running in resilient local persistence mode (store.json).');
      hasLoggedStatus = true;
    }
    return false;
  }

  if (!uri) {
    if (!hasLoggedStatus) {
      console.log('📦 MONGODB_URI not set. Running in resilient local persistence mode (store.json).');
      hasLoggedStatus = true;
    }
    return false;
  }

  // Sanitize common copy-paste mistakes
  uri = uri.trim();
  if (uri.startsWith('MONGODB_URI=')) {
    uri = uri.replace(/^MONGODB_URI=/, '').trim();
  }
  uri = uri.replace(/^["']|["']$/g, '').trim();

  connectPromise = (async () => {
    try {
      const conn = await mongoose.connect(uri, {
        serverSelectionTimeoutMS: process.env.VERCEL ? 8000 : 4000,
        autoIndex: true
      });

      console.log(`\n✅ MongoDB Atlas Connected: ${conn.connection.host} [DB: ${conn.connection.name}]`);
      hasLoggedStatus = true;

      // Trigger background sync of localStore data to MongoDB (skip heavy write loop in cold serverless if already synced)
      if (!process.env.VERCEL) {
        import('../services/syncService.js').then(s => s.syncLocalStoreToMongo()).catch(e => {
          console.warn('Sync service trigger note:', e.message);
        });
      }

      return true;
    } catch (error) {
      // Try fallback to local MongoDB service if installed (local dev only)
      if (!process.env.VERCEL) {
        try {
          const localConn = await mongoose.connect('mongodb://127.0.0.1:27017/battle_of_the_maroons', {
            serverSelectionTimeoutMS: 1500
          });
          console.log(`✅ Connected to Local MongoDB Service on localhost:27017!`);
          hasLoggedStatus = true;

          import('../services/syncService.js').then(s => s.syncLocalStoreToMongo()).catch(() => {});
          return true;
        } catch (localErr) {
          // Both cloud and local MongoDB unreachable
        }
      }

      if (!hasLoggedStatus) {
        console.log('\n=============================================================');
        console.log('⚠️  MONGODB ATLAS NOT YET CONNECTED:', error.message);
        console.log('👉 Check Atlas Network Access (0.0.0.0/0) and MONGODB_URI env var.');
        console.log('=============================================================\n');
        hasLoggedStatus = true;
      }

      return false;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
}

// Active background auto-reconnect probe every 15 seconds
export function startAutoReconnect() {
  setInterval(async () => {
    if (!isDbConnected() && process.env.USE_LOCAL_DB !== 'true') {
      try {
        const connected = await connectDB();
        if (connected) {
          console.log('🎉 Auto-reconnect succeeded! MongoDB Atlas is now online & in sync.');
        }
      } catch (e) {}
    }
  }, 15000);
}

export function isDbConnected() {
  return mongoose.connection && mongoose.connection.readyState === 1;
}
