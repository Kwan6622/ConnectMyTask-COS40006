import AsyncStorage from "@react-native-async-storage/async-storage";
import axios from "axios";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";
import { api, setApiAccessToken } from "@/services/api";
import { buildLocationEvidence } from "@/utils/locationVerification";
import {
  LOCATION_MIN_UPLOAD_DISTANCE_METERS,
  LOCATION_MIN_UPLOAD_INTERVAL_MS,
  shouldUploadLocation,
  type LastUploadedLocation,
} from "@/utils/locationSharing";

export const LOCATION_BACKGROUND_TASK = "connectmytask-background-location";

const ACTIVE_TASK_KEY = "location-sharing-active-task";
const LAST_LOCATION_KEY = "location-sharing-last-upload";
const AUTH_STORAGE_KEY = "mobile-auth-storage";
const MAX_LOCATION_SHARING_ACCURACY_METERS = 100;
let foregroundSubscription: Location.LocationSubscription | null = null;
let locationUpdateQueue: Promise<void> = Promise.resolve();

type PersistedAuthState = {
  state?: {
    token?: string | null;
  };
};

async function restoreApiAccessToken(): Promise<void> {
  const serializedAuth = await AsyncStorage.getItem(AUTH_STORAGE_KEY);
  if (!serializedAuth) throw new Error("Sign in again before sharing your location.");

  const persistedAuth = JSON.parse(serializedAuth) as PersistedAuthState;
  const token = persistedAuth.state?.token;
  if (!token) throw new Error("Sign in again before sharing your location.");
  setApiAccessToken(token);
}

async function uploadLocationUpdates(
  taskId: string | number,
  locations: Location.LocationObject[]
): Promise<void> {
  await restoreApiAccessToken();
  const storedLastLocation = await AsyncStorage.getItem(LAST_LOCATION_KEY);
  let lastUploaded = storedLastLocation
    ? JSON.parse(storedLastLocation) as LastUploadedLocation
    : null;

  for (const location of locations) {
    const { coords, timestamp } = location;
    if (coords.accuracy == null || !Number.isFinite(coords.accuracy)
      || coords.accuracy <= 0 || coords.accuracy > MAX_LOCATION_SHARING_ACCURACY_METERS) {
      continue;
    }

    const uploadStartedAt = Date.now();
    if (!shouldUploadLocation(coords, lastUploaded, uploadStartedAt)) continue;

    await api.tracking.update({
      taskId: Number(taskId),
      ...buildLocationEvidence(coords, timestamp),
      source: "GPS",
    });
    lastUploaded = {
      latitude: coords.latitude,
      longitude: coords.longitude,
      uploadedAt: uploadStartedAt,
    };
    await AsyncStorage.setItem(LAST_LOCATION_KEY, JSON.stringify(lastUploaded));
  }
}

async function handleLocationUploadError(taskError: unknown): Promise<void> {
  console.error("[backgroundLocation] Unable to upload location.", taskError);
  if (axios.isAxiosError(taskError)
    && [401, 403, 409].includes(taskError.response?.status ?? 0)) {
    try {
      await stopLocationSharing();
    } catch (stopError) {
      console.error("[backgroundLocation] Unable to stop sharing after a rejected update.", stopError);
    }
  }
}

function enqueueLocationUpdates(taskId: string | number, locations: Location.LocationObject[]): Promise<void> {
  const queuedUpdate = locationUpdateQueue.then(async () => {
    const activeTaskId = await AsyncStorage.getItem(ACTIVE_TASK_KEY);
    if (activeTaskId !== String(taskId)) return;
    await uploadLocationUpdates(taskId, locations);
  });
  locationUpdateQueue = queuedUpdate.catch(handleLocationUploadError);
  return locationUpdateQueue;
}

TaskManager.defineTask(LOCATION_BACKGROUND_TASK, async ({ data, error }) => {
  if (error) {
    console.error("[backgroundLocation] Location task failed.", error);
    return;
  }

  const locations = (data as { locations?: Location.LocationObject[] } | undefined)?.locations ?? [];
  if (locations.length === 0) return;

  try {
    const activeTaskId = await AsyncStorage.getItem(ACTIVE_TASK_KEY);
    if (!activeTaskId) return;
    await enqueueLocationUpdates(activeTaskId, locations);
  } catch (taskError) {
    await handleLocationUploadError(taskError);
  }
});

export async function isLocationSharing(taskId: string | number): Promise<boolean> {
  if (Platform.OS !== "android" && Platform.OS !== "ios") return false;
  const activeTaskId = await AsyncStorage.getItem(ACTIVE_TASK_KEY);
  if (String(activeTaskId) !== String(taskId)) return false;
  if (Platform.OS === "android") {
    return Location.hasStartedLocationUpdatesAsync(LOCATION_BACKGROUND_TASK);
  }
  return foregroundSubscription !== null;
}

export async function startLocationSharing(taskId: string | number): Promise<void> {
  if (Platform.OS !== "android" && Platform.OS !== "ios") {
    throw new Error("Location sharing is available only in the mobile app.");
  }
  const numericTaskId = Number(taskId);
  if (!Number.isSafeInteger(numericTaskId) || numericTaskId <= 0) {
    throw new Error("Unable to start location sharing for this task.");
  }

  const foregroundPermission = await Location.requestForegroundPermissionsAsync();
  if (foregroundPermission.status !== "granted") {
    throw new Error("Allow location access while using the app to share your journey.");
  }

  if (Platform.OS === "android") {
    const backgroundPermission = await Location.requestBackgroundPermissionsAsync();
    if (backgroundPermission.status !== "granted") {
      throw new Error("Allow background location access in Android settings to keep sharing when the app is closed.");
    }
  }

  if (Platform.OS === "android") {
    if (await Location.hasStartedLocationUpdatesAsync(LOCATION_BACKGROUND_TASK)) {
      await Location.stopLocationUpdatesAsync(LOCATION_BACKGROUND_TASK);
    }
  } else {
    foregroundSubscription?.remove();
    foregroundSubscription = null;
  }
  await AsyncStorage.removeItem(ACTIVE_TASK_KEY);
  await AsyncStorage.removeItem(LAST_LOCATION_KEY);

  const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  if (position.coords.accuracy == null || !Number.isFinite(position.coords.accuracy)
    || position.coords.accuracy <= 0
    || position.coords.accuracy > MAX_LOCATION_SHARING_ACCURACY_METERS) {
    throw new Error(`GPS accuracy must be ${MAX_LOCATION_SHARING_ACCURACY_METERS} metres or better to share your location.`);
  }

  await uploadLocationUpdates(numericTaskId, [position]);
  await AsyncStorage.setItem(ACTIVE_TASK_KEY, String(numericTaskId));

  try {
    const options: Location.LocationOptions = Platform.OS === "android"
      ? {
        accuracy: Location.Accuracy.High,
        timeInterval: LOCATION_MIN_UPLOAD_INTERVAL_MS,
        distanceInterval: LOCATION_MIN_UPLOAD_DISTANCE_METERS,
      }
      : {
        accuracy: Location.Accuracy.High,
        distanceInterval: 0,
      };
    if (Platform.OS === "android") {
      await Location.startLocationUpdatesAsync(LOCATION_BACKGROUND_TASK, {
        ...options,
        foregroundService: {
          notificationTitle: "ConnectMyTask location sharing",
          notificationBody: "Your location is shared with the requester while you work.",
          killServiceOnDestroy: false,
        },
      });
    } else {
      foregroundSubscription = await Location.watchPositionAsync(options, (location) => {
        void enqueueLocationUpdates(numericTaskId, [location]);
      });
    }
  } catch (error) {
    await AsyncStorage.removeItem(ACTIVE_TASK_KEY);
    await AsyncStorage.removeItem(LAST_LOCATION_KEY);
    throw error;
  }
}

export async function stopLocationSharing(taskId?: string | number): Promise<void> {
  if (Platform.OS !== "android" && Platform.OS !== "ios") return;
  const activeTaskId = await AsyncStorage.getItem(ACTIVE_TASK_KEY);
  if (taskId != null && activeTaskId != null && String(activeTaskId) !== String(taskId)) return;

  if (Platform.OS === "android") {
    if (await Location.hasStartedLocationUpdatesAsync(LOCATION_BACKGROUND_TASK)) {
      await Location.stopLocationUpdatesAsync(LOCATION_BACKGROUND_TASK);
    }
  } else {
    foregroundSubscription?.remove();
    foregroundSubscription = null;
  }
  await AsyncStorage.removeItem(ACTIVE_TASK_KEY);
  await AsyncStorage.removeItem(LAST_LOCATION_KEY);
}
