
import firebase from "firebase/compat/app";
import "firebase/compat/analytics";
import { getDatabase } from "firebase/database";
import { getAuth } from "firebase/auth";
import { getStorage } from "firebase/storage";

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyBJlSM4rkgCW6YzyrU0EPXGwT3Ken8jqLE",
  authDomain: "eccohost.firebaseapp.com",
  databaseURL: "https://eccohost-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "eccohost",
  storageBucket: "eccohost.firebasestorage.app",
  messagingSenderId: "28940637244",
  appId: "1:28940637244:web:ee328dfbefea4ad9cd9f39",
  measurementId: "G-K37P2J55RT"
};

// Initialize Firebase
// Check for existing apps to prevent initialization errors during hot-reload
const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(firebaseConfig);

// Initialize Analytics (only in browser environment)
const analytics = typeof window !== 'undefined' ? firebase.analytics() : null;

// Initialize Auth
export const auth = getAuth(app);

// Initialize Realtime Database and export it for use in LiveChatContext
// We cast 'app' to any because the compat App type might technically differ 
// from the modular FirebaseApp type expected by getDatabase, but they are compatible at runtime.
export const db = getDatabase(app as any);

// Initialize Firebase Storage
export const storage = getStorage(app as any);
