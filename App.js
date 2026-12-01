import { useRef, useState } from 'react';
import {
  Alert,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';

// 後端部署完成後，再把空字串換成 Render 網址
// 例如：https://你的服務名稱.onrender.com
const API_BASE_URL = '';

const moods = ['開心', '平靜', '普通', '難過', '焦慮'];

export default function App() {
  const cameraRef = useRef(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  const [selectedMood, setSelectedMood] = useState('');
  const [locationText, setLocationText] = useState('');
  const [message, setMessage] = useState('請選擇一項資料開始記錄。');
  const [busy, setBusy] = useState(false);

  async function sendJson(path, data) {
    if (!API_BASE_URL) {
      throw new Error('後端尚未設定，這筆資料目前還沒有上傳。');
    }

    const response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      throw new Error(`伺服器回應 ${response.status}`);
    }

    return response.json();
  }

  async function saveMood() {
    if (!selectedMood) {
      Alert.alert('請先選擇情緒');
      return;
    }

    try {
      await sendJson('/api/sentiments', {
        sentiment: selectedMood,
        created_at: new Date().toISOString(),
      });
      setMessage(`情緒「${selectedMood}」已送出。`);
    } catch (error) {
      Alert.alert('尚未上傳', error.message);
    }
  }

  async function getLocation() {
    try {
      const permission =
        await Location.requestForegroundPermissionsAsync();

      if (!permission.granted) {
        Alert.alert('需要定位權限', '請允許 EmoGo 使用位置資訊。');
        return;
      }

      const position = await Location.getCurrentPositionAsync({});
      const { latitude, longitude } = position.coords;

      setLocationText(
        `緯度 ${latitude.toFixed(5)}，經度 ${longitude.toFixed(5)}`
      );

      await sendJson('/api/locations', {
        latitude,
        longitude,
        created_at: new Date().toISOString(),
      });

      setMessage('GPS 座標已送出。');
    } catch (error) {
      Alert.alert('尚未上傳', error.message);
    }
  }

  async function recordVlog() {
    if (!cameraPermission?.granted) {
      await requestCameraPermission();
      return;
    }

    if (!cameraRef.current || busy) return;

    try {
      setBusy(true);
      setMessage('正在錄製 1 秒 vlog…');

      const video = await cameraRef.current.recordAsync({ maxDuration: 1 });

      if (!video?.uri) {
        throw new Error('沒有取得影片檔案。');
      }

      if (!API_BASE_URL) {
        setMessage('影片已錄製在手機暫存區；後端尚未設定，因此還沒上傳。');
        Alert.alert('錄影完成', '下一步設定後端後，才能將影片上傳保存。');
        return;
      }

      const fileName = video.uri.split('/').pop() || `vlog-${Date.now()}.mp4`;
      const isMov = fileName.toLowerCase().endsWith('.mov');
      const form = new FormData();

      form.append('file', {
        uri: video.uri,
        name: fileName,
        type: isMov ? 'video/quicktime' : 'video/mp4',
      });

      form.append('created_at', new Date().toISOString());

      const response = await fetch(`${API_BASE_URL}/api/vlogs`, {
        method: 'POST',
        body: form,
      });

      if (!response.ok) {
        throw new Error(`伺服器回應 ${response.status}`);
      }

      setMessage('Vlog 已送出。');
    } catch (error) {
      Alert.alert('錄影或上傳失敗', error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.kicker}>EMOGO · DAILY CHECK-IN</Text>
        <Text style={styles.title}>今天的你，感覺如何？</Text>
        <Text style={styles.subtitle}>
          記錄情緒、短影片與所在位置。
        </Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>01　情緒紀錄</Text>
          <Text style={styles.body}>選一個最接近現在心情的詞：</Text>

          <View style={styles.moods}>
            {moods.map((mood) => (
              <TouchableOpacity
                key={mood}
                onPress={() => setSelectedMood(mood)}
                style={[
                  styles.moodButton,
                  selectedMood === mood && styles.moodSelected,
                ]}
              >
                <Text
                  style={[
                    styles.moodText,
                    selectedMood === mood && styles.moodTextSelected,
                  ]}
                >
                  {mood}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity style={styles.primaryButton} onPress={saveMood}>
            <Text style={styles.primaryText}>送出情緒</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>02　1 秒 Vlog</Text>
          <Text style={styles.body}>
            允許相機權限後，按下按鈕錄製一段短影片。
          </Text>

          {cameraPermission?.granted ? (
            <CameraView
              ref={cameraRef}
              style={styles.camera}
              mode="video"
              facing="front"
              mute
            />
          ) : (
            <View style={styles.cameraPlaceholder}>
              <Text style={styles.placeholderText}>相機預覽會顯示在這裡</Text>
            </View>
          )}

          <TouchableOpacity
            style={styles.primaryButton}
            onPress={recordVlog}
            disabled={busy}
          >
            <Text style={styles.primaryText}>
              {cameraPermission?.granted ? '錄製 1 秒 Vlog' : '允許相機並繼續'}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>03　GPS 位置</Text>
          <Text style={styles.body}>按下按鈕取得目前座標。</Text>

          <TouchableOpacity style={styles.primaryButton} onPress={getLocation}>
            <Text style={styles.primaryText}>取得並送出位置</Text>
          </TouchableOpacity>

          {!!locationText && <Text style={styles.location}>{locationText}</Text>}
        </View>

        <Text style={styles.status}>{message}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F5F2EC' },
  container: { padding: 22, paddingBottom: 40 },
  kicker: {
    color: '#607C70',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.5,
    marginTop: 14,
  },
  title: {
    color: '#24352E',
    fontSize: 28,
    fontWeight: '800',
    marginTop: 10,
  },
  subtitle: { color: '#6B746E', fontSize: 15, marginTop: 7, marginBottom: 20 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 18,
    marginBottom: 14,
  },
  cardTitle: { color: '#24352E', fontSize: 18, fontWeight: '700' },
  body: { color: '#6B746E', fontSize: 14, marginTop: 8, marginBottom: 12 },
  moods: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  moodButton: {
    borderWidth: 1,
    borderColor: '#D9DED8',
    borderRadius: 20,
    paddingVertical: 9,
    paddingHorizontal: 14,
  },
  moodSelected: { backgroundColor: '#DDEBE2', borderColor: '#6F9580' },
  moodText: { color: '#48564D', fontSize: 14 },
  moodTextSelected: { color: '#294C38', fontWeight: '700' },
  primaryButton: {
    backgroundColor: '#557B68',
    borderRadius: 12,
    padding: 13,
    alignItems: 'center',
    marginTop: 14,
  },
  primaryText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  camera: { height: 190, borderRadius: 12, overflow: 'hidden' },
  cameraPlaceholder: {
    height: 150,
    backgroundColor: '#EAEDE8',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderText: { color: '#758078' },
  location: { color: '#43594A', marginTop: 12, fontSize: 14 },
  status: {
    color: '#68736B',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 20,
  },
});