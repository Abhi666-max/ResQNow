import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  type TripFeedbackRow,
  fetchTripFeedbackForRequest,
  submitTripFeedback,
} from '@/services/feedback';

interface TripFeedbackCardProps {
  requestId: string;
  patientId: string;
  driverId: string;
}

export function TripFeedbackCard({
  requestId,
  patientId,
  driverId,
}: TripFeedbackCardProps) {
  const [existing, setExisting] = useState<TripFeedbackRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [skipped, setSkipped] = useState(false);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchTripFeedbackForRequest(requestId)
      .then((row) => {
        if (active) setExisting(row);
      })
      .catch(() => {
        // Non-fatal; allow user to attempt submission
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [requestId]);

  if (loading || skipped) {
    return null;
  }

  if (existing) {
    return (
      <View className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 gap-1">
        <Text className="text-xs font-bold text-emerald-900">
          Feedback Submitted ({existing.rating}/5 ★)
        </Text>
        {existing.comment ? (
          <Text className="text-xs text-emerald-800">{existing.comment}</Text>
        ) : null}
      </View>
    );
  }

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const saved = await submitTripFeedback({
        requestId,
        patientId,
        driverId,
        rating,
        comment,
        isAnonymous,
      });
      setExisting(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View className="rounded-2xl bg-slate-900 border border-slate-800 p-4 gap-3 shadow-lg">
      <View className="flex-row items-center justify-between">
        <Text className="text-xs font-heading font-bold uppercase tracking-wider text-slate-200">
          Rate Your Driver
        </Text>
        <Pressable onPress={() => setSkipped(true)}>
          <Text className="text-xs font-semibold text-slate-400">Skip</Text>
        </Pressable>
      </View>

      <View className="flex-row gap-2">
        {[1, 2, 3, 4, 5].map((star) => (
          <Pressable
            key={star}
            onPress={() => setRating(star)}
            className={`w-10 h-10 rounded-xl items-center justify-center border ${
              star <= rating
                ? 'bg-amber-100 border-amber-400'
                : 'bg-white border-slate-200'
            }`}
          >
            <Text className={`text-lg ${star <= rating ? 'text-amber-600' : 'text-slate-300'}`}>
              ★
            </Text>
          </Pressable>
        ))}
      </View>

      <TextInput
        value={comment}
        onChangeText={setComment}
        placeholder="Optional feedback about the trip..."
        placeholderTextColor="#94A3B8"
        multiline
        className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-900 min-h-[60px]"
      />

      <View className="flex-row items-center justify-between">
        <Text className="text-xs font-medium text-slate-300">Submit anonymously</Text>
        <Switch
          value={isAnonymous}
          onValueChange={setIsAnonymous}
          trackColor={{ false: '#CBD5E1', true: '#0F172A' }}
        />
      </View>

      {error ? <Text className="text-xs text-emergencyDark">{error}</Text> : null}

      <Pressable
        onPress={() => void handleSubmit()}
        disabled={submitting}
        className="min-h-[44px] rounded-xl bg-info items-center justify-center"
      >
        {submitting ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text className="text-xs font-bold text-white">Submit Feedback</Text>
        )}
      </Pressable>
    </View>
  );
}
