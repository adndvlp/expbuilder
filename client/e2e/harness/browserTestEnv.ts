export function browserTestEnv(apiUrl = "http://localhost:3000") {
  return {
    VITE_FIREBASE_API_KEY: "AIzaSyTestKey00000000000000000000000",
    VITE_FIREBASE_AUTH_DOMAIN: "test-project.firebaseapp.com",
    VITE_FIREBASE_PROJECT_ID: "test-project",
    VITE_FIREBASE_STORAGE_BUCKET: "test-project.appspot.com",
    VITE_FIREBASE_MESSAGING_SENDER_ID: "000000000000",
    VITE_FIREBASE_APP_ID: "1:000000000000:web:0000000000000000000000",
    VITE_API_URL: apiUrl,
    VITE_DATA_API_URL: `${apiUrl}/api/data`,
  };
}
