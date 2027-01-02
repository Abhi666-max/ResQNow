import {
  AudioModule,
  type AudioPlayer,
  createAudioPlayer,
  RecordingPresets,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  fetchTripMessages,
  getVoiceNoteSignedUrl,
  sendTripTextMessage,
  type TripMessage,
  uploadAndSendVoiceNote,
} from '@/services/chat';
import { supabase } from '@/services/supabase';
import { translateMessageText, type TranslationResult } from '@/services/translation';
import { useDriverPrefsStore } from '@/stores/driverPrefsStore';

interface TripChatModalProps {
  visible: boolean;
  onClose: () => void;
  requestId: string;
  userId: string;
  senderRole: 'patient' | 'driver';
  canSend: boolean;
  title?: string;
}

export function TripChatModal({
  visible,
  onClose,
  requestId,
  userId,
  senderRole,
  canSend,
  title = 'Trip Chat',
}: TripChatModalProps) {
  const [messages, setMessages] = useState<TripMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [recordedUri, setRecordedUri] = useState<string | null>(null);
  const [recordedDurationMs, setRecordedDurationMs] = useState<number>(0);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [translations, setTranslations] = useState<Record<string, TranslationResult>>({});
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const playerRef = useRef<AudioPlayer | null>(null);
  const language = useDriverPrefsStore((s) => s.language);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);

  const loadMessages = useCallback(async () => {
    if (!requestId) return;
    try {
      const rows = await fetchTripMessages(requestId);
      setMessages(rows);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load chat.');
    } finally {
      setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    if (!visible || !requestId) return;
    // Clear previous trip/account state immediately to prevent stale message leakage
    setMessages([]);
    setTranslations({});
    setText('');
    setError(null);
    setLoading(true);
    void loadMessages();

    const channel = supabase
      .channel(`trip-chat-${senderRole}-${userId}-${requestId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'trip_messages',
          filter: `request_id=eq.${requestId}`,
        },
        () => {
          void loadMessages();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [visible, requestId, userId, senderRole, loadMessages]);

  // Clear cached translations whenever the target language changes
  useEffect(() => {
    setTranslations({});
  }, [language]);

  useEffect(() => {
    if (!visible || !messages.length) return;
    const textMsgs = messages.filter(
      (m) => m.message_type !== 'voice' && m.sender_id !== userId && m.body?.trim()
    );
    for (const m of textMsgs) {
      if (translations[m.id]) continue;
      void translateMessageText(m.body ?? '', language).then((res) => {
        setTranslations((prev) => ({ ...prev, [m.id]: res }));
      });
    }
  }, [visible, messages, userId, language, translations]);

  useEffect(() => {
    return () => {
      if (playerRef.current) {
        playerRef.current.remove();
        playerRef.current = null;
      }
    };
  }, []);

  const handleSend = async () => {
    if (!canSend || sending || !text.trim()) return;
    setSending(true);
    setError(null);
    try {
      await sendTripTextMessage({
        requestId,
        senderId: userId,
        senderRole,
        body: text,
      });
      setText('');
      await loadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleRecord = async () => {
    if (sending) return;
    setError(null);
    try {
      if (recorderState.isRecording) {
        await recorder.stop();
        setRecordedUri(recorder.uri ?? null);
        setRecordedDurationMs(recorderState.durationMillis ?? 1000);
      } else {
        const perm = await AudioModule.requestRecordingPermissionsAsync();
        if (!perm.granted) {
          setError('Microphone permission is required to record voice notes.');
          return;
        }
        await AudioModule.setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
        });
        setRecordedUri(null);
        await recorder.prepareToRecordAsync();
        recorder.record();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record voice note.');
    }
  };

  const handlePlayUri = async (uri: string, id: string) => {
    try {
      setError(null);
      if (playerRef.current) {
        playerRef.current.remove();
        playerRef.current = null;
      }
      setPlayingId(id);
      const player = createAudioPlayer({ uri });
      playerRef.current = player;
      player.play();
    } catch (err) {
      setPlayingId(null);
      setError(err instanceof Error ? err.message : 'Unable to play audio.');
    }
  };

  const handleSendVoice = async () => {
    if (!canSend || sending || !recordedUri) return;
    setSending(true);
    setError(null);
    try {
      await uploadAndSendVoiceNote({
        requestId,
        senderId: userId,
        senderRole,
        fileUri: recordedUri,
        durationMs: recordedDurationMs,
      });
      setRecordedUri(null);
      setRecordedDurationMs(0);
      await loadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send voice note.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView className="flex-1 bg-bgPrimary">
        <KeyboardAvoidingView
          className="flex-1"
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View className="flex-row items-center justify-between px-4 py-3 bg-bgSurface border-b border-slate-200">
            <Text className="text-base font-bold text-slate-900">{title}</Text>
            <Pressable
              onPress={onClose}
              className="min-h-[38px] px-3 rounded-xl bg-slate-100 items-center justify-center"
            >
              <Text className="text-xs font-bold text-slate-800">Close</Text>
            </Pressable>
          </View>

          {error ? (
            <View className="mx-4 mt-3 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
              <Text className="text-xs text-emergencyDark">{error}</Text>
            </View>
          ) : null}

          <ScrollView
            ref={scrollRef}
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
            className="flex-1 px-4"
            contentContainerStyle={{ paddingVertical: 14, gap: 10 }}
          >
            {loading ? (
              <ActivityIndicator color="#0F172A" />
            ) : messages.length === 0 ? (
              <Text className="text-xs text-slate-500 text-center mt-8">
                No messages yet. Send a message to coordinate pickup.
              </Text>
            ) : (
              messages.map((m) => {
                const isMine = m.sender_id === userId;
                return (
                  <View
                    key={m.id}
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 ${
                      isMine
                        ? 'self-end bg-slate-900'
                        : 'self-start bg-bgSurface border border-slate-200'
                    }`}
                  >
                    <Text
                      className={`text-sm ${isMine ? 'text-white' : 'text-slate-900'}`}
                    >
                      {m.message_type === 'voice'
                        ? `Voice note (${Math.max(1, Math.round((m.audio_duration_ms ?? 0) / 1000))}s)`
                        : m.body}
                    </Text>
                    {m.message_type === 'voice' && m.audio_path ? (
                      <Pressable
                        onPress={() =>
                          void getVoiceNoteSignedUrl(m.audio_path!)
                            .then((url) => handlePlayUri(url, m.id))
                            .catch((err) =>
                              setError(
                                err instanceof Error ? err.message : 'Unable to load voice note.'
                              )
                            )
                        }
                        className="mt-1.5 px-2.5 py-1 rounded-lg bg-slate-700/80 self-start"
                      >
                        <Text className="text-[11px] font-bold text-white">
                          {playingId === m.id ? '▶ Playing' : '▶ Play'}
                        </Text>
                      </Pressable>
                    ) : null}
                    {m.message_type !== 'voice' && !isMine && translations[m.id] ? (
                      <View className="mt-1.5 pt-1.5 border-t border-slate-200/80">
                        {translations[m.id].translatedText ? (
                          <Text className="text-xs text-indigo-700 font-medium">
                            {translations[m.id].translatedText}
                          </Text>
                        ) : (
                          <Text className="text-[11px] text-slate-400 italic">
                            Translation unavailable
                          </Text>
                        )}
                      </View>
                    ) : null}
                    <Text
                      className={`text-[10px] mt-1 ${
                        isMine ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      {new Date(m.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </Text>
                  </View>
                );
              })
            )}
          </ScrollView>

          {canSend ? (
            <View className="bg-bgSurface border-t border-slate-200 p-3 gap-2">
              {recordedUri ? (
                <View className="flex-row items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                  <Text className="text-xs font-semibold text-slate-700">
                    Recorded ({Math.max(1, Math.round(recordedDurationMs / 1000))}s)
                  </Text>
                  <View className="flex-row items-center gap-2">
                    <Pressable
                      onPress={() => void handlePlayUri(recordedUri, 'preview')}
                      className="px-2.5 py-1 rounded-lg bg-slate-200"
                    >
                      <Text className="text-xs font-bold text-slate-800">Preview</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setRecordedUri(null);
                        setRecordedDurationMs(0);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-rose-100"
                    >
                      <Text className="text-xs font-bold text-rose-700">Discard</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void handleSendVoice()}
                      disabled={sending}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600"
                    >
                      <Text className="text-xs font-bold text-white">
                        {sending ? 'Uploading...' : 'Send'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
              <View className="flex-row items-center gap-2">
                <Pressable
                  onPress={() => void handleToggleRecord()}
                  disabled={sending}
                  className={`min-h-[44px] px-3 rounded-xl items-center justify-center ${
                    recorderState.isRecording ? 'bg-rose-600' : 'bg-slate-200'
                  }`}
                >
                  <Text
                    className={`text-xs font-bold ${
                      recorderState.isRecording ? 'text-white' : 'text-slate-800'
                    }`}
                  >
                    {recorderState.isRecording ? 'Stop' : 'Mic'}
                  </Text>
                </Pressable>
                <TextInput
                  value={text}
                  onChangeText={setText}
                  placeholder="Type a message..."
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm text-slate-900"
                  editable={!sending}
                />
                <Pressable
                  onPress={() => void handleSend()}
                  disabled={sending || !text.trim()}
                  className={`min-h-[44px] px-4 rounded-xl items-center justify-center ${
                    sending || !text.trim() ? 'bg-slate-300' : 'bg-emergency'
                  }`}
                >
                  {sending ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text className="text-xs font-bold text-white">Send</Text>
                  )}
                </Pressable>
              </View>
            </View>
          ) : (
            <View className="p-3 bg-slate-100 border-t border-slate-200 items-center">
              <Text className="text-xs text-slate-500">
                Chat is closed for completed or cancelled trips.
              </Text>
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
