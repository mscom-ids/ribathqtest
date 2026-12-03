# Ribathul Quran — Flutter Parent Mobile App (`mobile/parent_flutter`)

Cache-first, offline-capable Flutter app for parents & guardians backed directly by the existing Express + PostgreSQL (Supabase) API and Firebase Cloud Messaging (FCM).

---

## Architecture Highlights

1. **Instant Cache-First Loading (0ms Open + Offline)**
   - Local SQLite store (`lib/storage/local_cache_db.dart`) caches `/api/parent/children` and every `/api/parent/dashboard` view (`home`, `assessment`, `attendance`, `hifz`, `exams`, `profile`) keyed by `(student_id, month, view)`.
   - On launch or child/month switch, `ParentRepository.openInstantAndSync()` emits saved SQLite snapshots immediately before frame 1, even offline.
   - Background sync fetches priority sections (`view=home` + `view=assessment`) in parallel first, then prefetches `attendance`, `hifz`, `exams`, and `profile`.

2. **Push Notifications via FCM (Keeping PostgreSQL!)**
   - `parent_devices` table stores parent/guardian mobile sessions (90-day rotating refresh tokens) alongside FCM `push_token`s.
   - Backend (`backend/src/services/parent-push.service.ts`) triggers FCM pushes via `firebase-admin` whenever:
     - **Attendance is marked** (notifies parents only when newly marked/changed or absent/late — avoids spam on unchanged re-saves).
     - **Leave / campus movement** happens (out-campus / institutional exit / return recorded).
     - **Exam results are finalized** (batch finalized notifications per student).
   - Invalid/unregistered tokens returned by FCM are automatically pruned from `parent_devices`.

3. **Backend + DB Latency Optimization**
   - Deploy **Express (`backend/`)** and **PostgreSQL (Supabase)** in the **same nearby region** (e.g., **Mumbai `ap-south-1`** or **Singapore `ap-southeast-1`**) with an **always-warm server** (no sleep/cold-start tier).
   - Enable `gzip` / `Accept-Encoding: gzip` (`compression()` is already enabled in Express).
   - Open **Profile → Measure Live Latency** inside the app to check live `App <-> Server RTT` and `Server <-> Postgres` ms via `GET /api/health?ping=true`.

---

## Setup & Run Guide

### 1. Configure Backend FCM Credentials
Create a Firebase project (Spark/Free plan is enough for FCM push notifications) and download a Service Account JSON key.

Add to `backend/.env` (see `backend/.env.fcm.example`):
```env
# Option A: file path on server
FIREBASE_SERVICE_ACCOUNT_PATH=./firebase-service-account.json

# Option B: inline credentials (great for Render / Railway / Fly / Docker)
# FIREBASE_PROJECT_ID=your-firebase-project-id
# FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxxx@your-firebase-project-id.iam.gserviceaccount.com
# FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

### 2. Install Flutter & Generate Platform Boilerplate (First Time Only)
On a machine with Flutter SDK + Android Studio installed:

```bash
cd mobile/parent_flutter

# Populate Android/iOS runner folders if missing platform files (MainActivity.kt, AppDelegate.swift, mipmaps)
flutter create --org com.ribath --project-name ribath_parent --platforms=android,ios .

# Restore packages
flutter pub get
```

> **Note:** Our custom `AndroidManifest.xml`, `android/app/build.gradle.kts`, `android/settings.gradle.kts`, and `ios/Runner/Info.plist` are already included; `flutter create .` fills in any remaining Gradle wrapper / `MainActivity.kt` / `AppDelegate.swift` / launcher icons without overwriting existing files (`flutter create` skips existing files or you can keep ours from git).

### 3. Add Mobile Firebase Configs (for FCM Push)
1. **Android:** In Firebase Console -> Add Android app with package `com.ribath.parent` -> download `google-services.json` -> place it at:
   `mobile/parent_flutter/android/app/google-services.json`
   Then uncomment the two `com.google.gms.google-services` lines in:
   - `android/settings.gradle.kts`
   - `android/app/build.gradle.kts`
2. **iOS (macOS + Xcode):** Add iOS app in Firebase -> place `GoogleService-Info.plist` into `ios/Runner/` via Xcode and enable **Push Notifications** + **Background Modes -> Remote notifications**.

### 4. Run Against Local or Production Backend
```bash
# Android Emulator hitting local backend on port 5000 (default 10.0.2.2:5000):
flutter run

# Real Phone / Production HTTPS API:
flutter run --dart-define=API_BASE_URL=https://your-production-api.com/api

# Release APK:
flutter build apk --release --dart-define=API_BASE_URL=https://your-production-api.com/api
```
You can also change the API URL directly on the Login screen under **Server URL Settings** without rebuilding during testing.
