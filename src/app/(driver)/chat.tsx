import {
  AudioModule,
  RecordingPresets,
  createAudioPlayer,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppButton } from '@/components/AppButton';
import {
  type TripMessage,
  fetchTripMessages,
  getVoiceNoteSignedUrl,
  sendTripTextMessage,
  uploadAndSendVoiceNote,
} from '@/services/chat';
import { supabase } from '@/services/supabase';
import { translateMessageText } from '@/services/translation';
import { useAuthStore } from '@/stores/authStore';
import { useDriverPrefsStore } from '@/stores/driverPrefsStore';

export default function DriverChatScreen() {
  const router = useRouter();
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  const user = useAuthStore((s) => s.user);
  const language = useDriverPrefsStore((s) => s.language);
  const autoTranslateEnabled = useDriverPrefsStore((s) => s.autoTranslateEnabled);

  const [messages, setMessages] = useState<TripMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [translatedIds, setTranslatedIds] = useState<Record<string, string>>({});

  const playerRef = useRef<ReturnType<typeof createAudioPlayer> | null>(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);

  useEffect(() => {
    if (!requestId) {
      setLoading(false);
      setError('No active trip selected.');
      return;
    }

    let active = true;
    // Clear previous trip state immediately to prevent stale message leakage
    setMessages([]);
    setTranslatedIds({});
    setText('');
    setLoading(true);
    setError(null);

    void fetchTripMessages(requestId)
      .then((rows) => {
        if (active) setMessages(rows);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load chat.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const channel = supabase
      .channel(`driver-trip-chat-${requestId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'trip_messages',
          filter: `request_id=eq.${requestId}`,
        },
        (payload) => {
          const next = payload.new as TripMessage;
          setMessages((prev) => (prev.some((m) => m.id === next.id) ? prev : [...prev, next]));
        }
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
      if (playerRef.current) {
        playerRef.current.remove();
        playerRef.current = null;
      }
    };
  }, [requestId]);

  const handleSendText = async () => {
    if (!requestId || !user?.id || !text.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      await sendTripTextMessage({
        requestId,
        senderId: user.id,
        senderRole: 'driver',
        body: text,
      });
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleRecord = async () => {
    if (!requestId || !user?.id || sending) return;
    setError(null);
    try {
      if (recorderState.isRecording) {
        await recorder.stop();
        const uri = recorder.uri;
        if (!uri) {
          setError('No audio recorded.');
          return;
        }
        setSending(true);
        await uploadAndSendVoiceNote({
          requestId,
          senderId: user.id,
          senderRole: 'driver',
          fileUri: uri,
          durationMs: recorderState.durationMillis ?? 0,
        });
      } else {
        const perm = await AudioModule.requestRecordingPermissionsAsync();
        if (!perm.granted) {
          setError('Microphone permission is required to record voice notes.');
          return;
        }
        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
        });
        await recorder.prepareToRecordAsync();
        recorder.record();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice note failed.');
    } finally {
      setSending(false);
    }
  };

  const handlePlayVoice = async (msg: TripMessage) => {
    if (!msg.audio_path) return;
    setError(null);
    try {
      if (playingId === msg.id && playerRef.current) {
        playerRef.current.pause();
        setPlayingId(null);
        return;
      }
      if (playerRef.current) {
        playerRef.current.remove();
        playerRef.current = null;
      }
      const signedUrl = await getVoiceNoteSignedUrl(msg.audio_path);
      const player = createAudioPlayer({ uri: signedUrl });
      playerRef.current = player;
      setPlayingId(msg.id);
      player.play();
    } catch (err) {
      setPlayingId(null);
      setError(err instanceof Error ? err.message : 'Unable to play voice note.');
    }
  };

  const handleTranslate = async (msg: TripMessage) => {
    if (!msg.body) return;
    const res = await translateMessageText(msg.body, language);
    setTranslatedIds((prev) => ({
      ...prev,
      [msg.id]: res.translatedText ?? 'Translation unavailable',
    }));
  };

  // Clear cached translations when target language changes
  useEffect(() => {
    setTranslatedIds({});
  }, [language]);

  useEffect(() => {
    if (!autoTranslateEnabled) return;
    const pending = messages.filter(
      (m) =>
        m.sender_id !== user?.id &&
        m.message_type !== 'voice' &&
        Boolean(m.body) &&
        !translatedIds[m.id]
    );
    if (pending.length === 0) return;
    let cancelled = false;
    void Promise.all(
      pending.map(async (m) => {
        const res = await translateMessageText(m.body ?? '', language);
        return [m.id, res.translatedText ?? 'Translation unavailable'] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      setTranslatedIds((prev) => {
        const next = { ...prev };
        for (const [id, text] of entries) {
          next[id] = text;
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [autoTranslateEnabled, messages, language, user?.id, translatedIds]);

  return (
    <SafeAreaView className="flex-1 bg-slate-50">
      <View className="flex-row items-center justify-between px-4 py-3 bg-white border-b border-slate-200">
        <AppButton
          label="← Active Trip"
          variant="outline"
          size="sm"
          fullWidth={false}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(driver)' as Href))}
        />
        <Text className="text-base font-heading font-bold text-slate-900">Trip Chat</Text>
        <View className="w-20" />
      </View>

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {error ? (
          <View className="mx-4 mt-3 rounded-2xl bg-rose-50 border border-rose-200 p-3">
            <Text className="text-xs text-emergencyDark">{error}</Text>
          </View>
        ) : null}

        {loading ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator color="#0F172A" />
          </View>
        ) : (
          <FlatList
            data={messages}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ padding: 16, gap: 10 }}
            ListEmptyComponent={
              <Text className="text-xs text-slate-500 text-center mt-8">
                No messages yet. Coordinate pickup details with the patient.
              </Text>
            }
            renderItem={({ item }) => {
              const isMine = item.sender_id === user?.id;
              const translation = translatedIds[item.id];
              return (
                <View
                  className={`max-w-[82%] rounded-2xl p-3.5 ${
                    isMine
                      ? 'self-end bg-info'
                      : 'self-start bg-white border border-slate-200'
                  }`}
                >
                  {item.message_type === 'voice' ? (
                    <Pressable
                      onPress={() => void handlePlayVoice(item)}
                      className="flex-row items-center gap-2"
                    >
                      <Text className={`text-xs font-bold ${isMine ? 'text-white' : 'text-slate-900'}`}>
                        {playingId === item.id ? '⏸ Pause Voice Note' : '▶ Play Voice Note'}
                      </Text>
                      <Text className={`text-[11px] ${isMine ? 'text-slate-600' : 'text-slate-500'}`}>
                        {Math.max(1, Math.round((item.audio_duration_ms ?? 1000) / 1000))}s
                      </Text>
                    </Pressable>
                  ) : (
                    <View className="gap-1.5">
                      <Text className={`text-sm ${isMine ? 'text-white' : 'text-slate-900'}`}>
                        {item.body}
                      </Text>
                      {!isMine && translation ? (
                        <Text className="text-[11px] text-slate-600 italic border-t border-slate-100 pt-1">
                          {translation}
                        </Text>
                      ) : null}
                      {!isMine && !translation ? (
                        <Pressable onPress={() => void handleTranslate(item)} className="self-start">
                          <Text className="text-[11px] font-semibold text-info">
                            Translate ({language.toUpperCase()})
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  )}
                  <Text
                    className={`text-[10px] mt-1 ${
                      isMine ? 'text-slate-600 text-right' : 'text-slate-500'
                    }`}
                  >
                    {new Date(item.created_at).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </Text>
                </View>
              );
            }}
          />
        )}

        <View className="flex-row items-center gap-2 px-4 py-3 bg-white border-t border-slate-200">
          <Pressable
            onPress={() => void handleToggleRecord()}
            disabled={sending}
            className={`w-11 h-11 rounded-2xl items-center justify-center ${
              recorderState.isRecording ? 'bg-emergency' : 'bg-slate-100 border border-slate-200'
            }`}
          >
            <Text className={`text-base ${recorderState.isRecording ? 'text-white' : 'text-slate-700'}`}>
              {recorderState.isRecording ? '■' : '🎙'}
            </Text>
          </Pressable>

          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Message patient..."
            placeholderTextColor="#94A3B8"
            className="flex-1 min-h-[44px] rounded-2xl border border-slate-200 bg-slate-100 px-3.5 text-sm text-slate-900"
          />

          <AppButton
            label="Send"
            variant="info"
            size="sm"
            fullWidth={false}
            loading={sending}
            disabled={!text.trim()}
            onPress={() => void handleSendText()}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
