import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/**
 * System notifications for the order flow.
 *
 * When the app is open, the app shows its own banner and this handler keeps the
 * system one quiet. When the app is in the background, the system notification
 * shows and sounds, so the waiter or the cook hears it.
 */
let allowed = false;

export async function prepareNotifications(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: false,
      shouldShowList: false,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('orders', {
      name: 'Orders and tokens',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 150, 250],
      lightColor: '#F3B956',
      sound: 'default',
    });
  }
  try {
    const current = await Notifications.getPermissionsAsync();
    let status = current.status;
    if (status !== 'granted') {
      status = (await Notifications.requestPermissionsAsync()).status;
    }
    allowed = status === 'granted';
  } catch {
    allowed = false;
  }
  return allowed;
}

/** Shows one system notification at once, outside the app. */
export async function notifyNow(title: string, body: string): Promise<void> {
  if (!allowed || Platform.OS === 'web') return;
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: 'default',
        ...(Platform.OS === 'android' ? { channelId: 'orders' } : {}),
      },
      trigger: null,
    });
  } catch {
    // The phone refused the notification. The in-app data still works.
  }
}
