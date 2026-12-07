import {
  getApps,
  initializeApp,
  cert,
  applicationDefault,
} from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
// Server defaults are public identifiers, not credentials. Avoid JSON module
// loading differences in serverless runtimes.
const config = { projectId: "capital-talabat", firestoreDatabaseId: "(default)" };
export function adminServices() {
  const app = firebaseAdminApp();
  return {
    db: getFirestore(
      app,
      process.env.FIREBASE_DATABASE_ID || config.firestoreDatabaseId,
    ),
    messaging: getMessaging(app),
  };
}

/** Initialize Firebase only as the FCM transport; notification data stays in Supabase. */
export function firebaseMessagingService() {
  const messaging = getMessaging(firebaseAdminApp());
  // Use the HTTP/1 transport for FCM v1 on Workers; Node HTTP/2 sessions are unavailable there.
  if (globalThis.navigator?.userAgent === 'Cloudflare-Workers') messaging.enableLegacyHttpTransport();
  return messaging;
}

function firebaseAdminApp() {
  const projectId = process.env.FIREBASE_PROJECT_ID || config.projectId;
  if (
    !process.env.FIRESTORE_EMULATOR_HOST &&
    !(process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY)
  )
    throw Object.assign(new Error("Firebase server credentials are not configured"), { code: "FIREBASE_ADMIN_NOT_CONFIGURED" });
  const app =
    getApps()[0] ||
    initializeApp({
      projectId,
      credential:
        process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY
          ? cert({
              projectId,
              clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
              privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(
                /\\n/g,
                "\n",
              ),
            })
          : applicationDefault(),
    });
  return app;
}
