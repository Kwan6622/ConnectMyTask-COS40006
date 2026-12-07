# ConnectMyTask Mobile

A React Native mobile application for task management built with Expo, TypeScript, and modern mobile development practices.

## 📱 Features

- **Task Management**: Create, read, update, and delete tasks
- **Priority Levels**: Organize tasks by high, medium, and low priority
- **Task Status**: Mark tasks as complete or incomplete
- **Due Dates**: Set and track task deadlines
- **User Authentication**: Secure login and logout functionality
- **Android Background Location**: Opt-in provider location sharing while the app is backgrounded, with an ongoing foreground-service notification
- **State Management**: Efficient state management with Zustand
- **Responsive Design**: Mobile-first UI design with React Native

## 🚀 Quick Start

### Prerequisites

- Node.js 18+ and npm 9+
- Expo CLI: `npm install -g expo-cli`
- iOS Simulator (macOS) or Android Emulator (Windows/Mac/Linux)

### Installation

1. **Navigate to the project directory**:
   ```bash
   cd frontend-mobile
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Start the development server**:
   ```bash
   npm start
   ```
   This starts Expo in LAN mode so a physical device can reach the development
   server. Keep the computer and device on the same Wi-Fi network.

4. **Run on your platform**:
   - **iOS**: Press `i` in the terminal or run `npm run ios`
   - **iOS via LAN (physical iPhone/iPad)**: run `npm run ios:lan`
   - **Real iPad from Windows/macOS (Expo Go, recommended)**: run `npm run ipad`
- **Android Emulator (recommended)**: Press `a` in the terminal or run `npm run android`
  - `npm run android` now auto-detects `adb`:
    - if `adb` is available, it opens Android emulator directly
    - if `adb` is missing, it falls back to Expo LAN mode for QR testing on Android device
   - **Android via LAN (physical device)**: run `npm run android:lan`
   - **Web**: Press `w` in the terminal or run `npm run web`

If Expo Go shows `Failed to download remote update`, stop any previous Expo
process using port 8081 and start again:

```bash
npm start
```

If the device and computer cannot connect over the same Wi-Fi network, use the
tunnel instead:

```bash
npm run start:tunnel
```

The tunnel only exposes the JavaScript bundle. Any API URL in
`EXPO_PUBLIC_API_URL` must still be reachable from the device; do not use
`localhost` for a physical device.

### Windows Quick Run

1. Open Android Emulator first (Android Studio).
2. In `frontend-mobile`:
```bash
npm install
npm run android
```
3. To open on real iPad/iPhone from Windows (Expo Go):
```bash
npm run ipad
```

### Test Android background location sharing

Background location requires a **native Android build**; Expo Go and the web app cannot run this app's location foreground service.

1. Start the backend and configure `.env` with an API URL reachable from the device. For a physical phone, use the computer's LAN IPv4 address, for example `EXPO_PUBLIC_API_URL=http://192.168.1.20:4000/api`. For an Android emulator, use `EXPO_PUBLIC_API_URL=http://10.0.2.2:4000/api`. The phone and computer must be on the same network, and the backend port must be reachable.
2. Connect an Android phone with USB debugging enabled (or start an emulator), then run:
   ```bash
   npm run android:native
   ```
   This builds and installs the native debug app. If you change `.env`, rebuild and reinstall so the API URL is embedded in the app. If the installed app cannot reach Metro over USB, start `npm start` in another terminal and run `adb reverse tcp:8081 tcp:8081`.
3. Sign in as the provider assigned to an active task with funded escrow, then open **Task live tracking** and tap **Start sharing journey**.
4. Grant location permission while using the app, then set the app's Android location permission to **Allow all the time**. Allow notifications so Android can show the ongoing location-sharing notification.
5. Press Home (do not force-stop the app). Check the requester task map for new provider locations. The app samples GPS every five seconds and uploads after at least 20 seconds or 20 metres of movement; Android power management may affect actual background timing. Tap **Stop sharing location** in the app to end the service and remove its notification.

On Windows, if CMake/Ninja fails with a filename or path longer than 260 characters, use a shorter checkout path and retry `npm run android:native`.

## 📂 Project Structure

```
src/
├── app/                    # Expo Router navigation structure
│   ├── _layout.tsx        # Root layout with safe area handling
│   └── index.tsx          # Home screen
├── components/            # Reusable React Native components
│   ├── Button.tsx         # Customizable button component
│   ├── Input.tsx          # Text input component
│   ├── TaskCard.tsx       # Task display card component
│   └── Badge.tsx          # Badge/label component
├── screens/               # Full-screen components
├── services/              # API services and integrations
│   ├── api.ts            # Axios API client setup
│   └── taskService.ts    # Task API methods
├── store/                 # Zustand state management
│   ├── authStore.ts      # Authentication state
│   └── taskStore.ts      # Task state management
├── types/                 # TypeScript type definitions
│   └── index.ts          # Task, User, Project types
└── utils/                 # Utility functions
    └── taskUtils.ts      # Task-related helpers
```

## 🛠️ Technology Stack

- **React Native**: Cross-platform mobile development
- **Expo**: Development platform and build system
- **TypeScript**: Type-safe JavaScript
- **Zustand**: Lightweight state management
- **Axios**: HTTP client for API requests
- **React Navigation**: Navigation library (via Expo Router)
- **TailwindCSS/NativeWind**: Utility-first styling (can be added)

## 📝 Available Scripts

```bash
# Start development server
npm start

# Run on iOS simulator
npm run ios

# Run on iOS via LAN (real iPhone/iPad on same Wi-Fi)
npm run ios:lan

# Run on real iPad/iPhone via Expo Go + tunnel (works from Windows too)
npm run ipad

# Run on Android emulator
npm run android

# Run Android using LAN host (for real device on same Wi-Fi)
npm run android:lan

# Native Android build flow (requires full Android SDK/Gradle setup)
npm run android:native

# Native iOS build flow (requires full Xcode setup)
npm run ios:native

# Run on web browser
npm run web

# Type checking
npm run type-check

# Linting
npm run lint

# Run tests
npm run test

# Run tests in CI mode
npm run test:ci

# Prebuild for native development
npm run prebuild
```

## 🔧 Configuration

### Environment Variables

Create a `.env.local` file in the project root:

```env
EXPO_PUBLIC_API_URL=http://YOUR_COMPUTER_LAN_IP:4000/api
```

For Expo Go on a physical phone, replace `YOUR_COMPUTER_LAN_IP` with the
computer's Wi-Fi IPv4 address (for example, `172.16.5.3`). Do not use
`localhost`, because that points to the phone itself.

Notes:
- Android emulator automatically maps `localhost` API host to `10.0.2.2`
- Real device on same Wi-Fi uses Expo LAN host rewrite automatically
- iOS supports foreground GPS sharing while the app is open. iOS may pause updates when the app is backgrounded or the screen is locked.
- The Android background location service requires the native build installed by `npm run android:native`; Expo Go does not include this app-specific native service.

### API Configuration

Edit [src/services/api.ts](src/services/api.ts) to configure the API base URL and interceptors.

## 📦 State Management

### Task Store
Manages all task-related state using Zustand:

```typescript
import { useTaskStore } from "@/store/taskStore";

const tasks = useTaskStore((state) => state.tasks);
```

### Auth Store
Manages authentication state:

```typescript
import { useAuthStore } from "@/store/authStore";

const { user, isAuthenticated, login, logout } = useAuthStore();
```

## 🎨 Components

### Button Component
```typescript
<Button
  title="Add Task"
  variant="primary"
  onPress={() => handleAdd()}
/>
```

### Input Component
```typescript
<Input
  placeholder="Enter task name"
  value={taskName}
  onChangeText={setTaskName}
/>
```

### TaskCard Component
```typescript
<TaskCard
  task={task}
  onPress={() => navigate(`/task/${task.id}`)}
  onToggle={() => handleToggle(task.id)}
  onDelete={() => handleDelete(task.id)}
/>
```

## 🔌 API Integration

Task service methods:

```typescript
import { taskService } from "@/services/taskService";

// Get all tasks
const tasks = await taskService.getAllTasks();

// Create task
const newTask = await taskService.createTask({
  title: "My Task",
  description: "Task description",
  priority: "high",
  completed: false,
});

// Update task
await taskService.updateTask(taskId, { completed: true });

// Delete task
await taskService.deleteTask(taskId);
```

## 🧪 Testing

Run tests with Jest:

```bash
npm run test
```

Run tests in CI mode:

```bash
npm run test:ci
```

## 📱 Building for Production

### iOS Build
```bash
eas build --platform ios
```

### Android Build
```bash
eas build --platform android
```

## 🤝 Contributing

1. Create a feature branch: `git checkout -b feature/your-feature`
2. Make your changes
3. Commit: `git commit -am 'Add feature'`
4. Push: `git push origin feature/your-feature`
5. Create a Pull Request

## 📄 License

This project is part of ConnectMyTask. All rights reserved.

## 🆘 Troubleshooting

### Common Issues

#### Metro Bundler Errors
Clear cache and reinstall:
```bash
rm -rf node_modules
npm install
npm start --clear
```

#### Port Already in Use
Kill the process on port 19000:
```bash
# On Windows
netstat -ano | findstr :19000
taskkill /PID <PID> /F

# On macOS/Linux
lsof -i :19000
kill -9 <PID>
```

#### Android Emulator Issues
Reset the emulator:
```bash
emulator -avd <emulator_name> -wipe-data
```

If Expo shows `Could not connect to the server` on Android, use localhost mode:
```bash
npm run android
```
and avoid `run:android` unless you need a native build.

#### iPad Simulator (macOS)
To test on iPad, boot an iPad simulator in Xcode first, then run:
```bash
npm run ios
```
Expo will open on the active iOS simulator.

#### Real iPad from Windows/macOS (Expo Go)
1. Start:
```bash
npm run ipad
```
2. Install Expo Go on iPad.
3. Scan the QR code from terminal/browser.
4. App opens directly on iPad (no Xcode required).

Note: `npm run ipad` tunnels the Expo app bundle only. If your backend API is still running on your local machine, set `EXPO_PUBLIC_API_URL` to your computer's current LAN IP and prefer `npm start` or `npm run ipad:lan` while the iPad is on the same Wi-Fi.

## 📚 Resources

- [Expo Documentation](https://docs.expo.dev/)
- [React Native Docs](https://reactnative.dev/)
- [Zustand Documentation](https://github.com/pmndrs/zustand)
- [TypeScript Handbook](https://www.typescriptlang.org/docs/)

## 📞 Support

For issues or questions, please refer to the main ConnectMyTask repository.

---

**Last Updated**: February 6, 2026
