import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Alert,
  StyleSheet,
  FlatList,
  KeyboardAvoidingView,
  Platform,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { RouteProp } from '@react-navigation/native'
import { supabase } from '../../lib/supabase'
import { colors, fonts, spacing, radius } from '../../lib/theme'
import { blockUser, reportUser } from '../../lib/safety'
import type { HomeStackParamList } from '../../types/navigation'

type Props = {
  navigation: NativeStackNavigationProp<HomeStackParamList, 'Chat'>
  route: RouteProp<HomeStackParamList, 'Chat'>
}

type Message = {
  id: string
  push_id: string
  sender_id: string
  content: string
  kind: 'user' | 'system'
  created_at: string
  sender: { phone: string; display_name: string | null }
}

function formatTime(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit', hour12: false })
}

export default function ChatScreen({ navigation, route }: Props) {
  const { pushId } = route.params
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState<Message[]>([])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [muted, setMuted] = useState(false)
  const listRef = useRef<FlatList>(null)

  const toggleMute = async () => {
    if (!currentUserId) return
    if (muted) {
      await supabase.from('chat_mutes').delete().eq('push_id', pushId).eq('user_id', currentUserId)
      setMuted(false)
    } else {
      const { error } = await supabase.from('chat_mutes').insert({ push_id: pushId, user_id: currentUserId })
      if (!error) setMuted(true)
    }
  }

  const loadPush = useCallback(async () => {
    const { data } = await supabase
      .from('pushes')
      .select('question')
      .eq('id', pushId)
      .single()
    if (data) setQuestion(data.question)
  }, [pushId])

  const loadMessages = useCallback(async () => {
    const { data } = await supabase
      .from('messages')
      .select('*, sender:profiles!sender_id(phone, display_name)')
      .eq('push_id', pushId)
      .order('created_at', { ascending: true })
    if (data) setMessages(data as Message[])
  }, [pushId])

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) setCurrentUserId(user.id)
    })
    loadPush()
    loadMessages()
    supabase.from('chat_mutes').select('push_id').eq('push_id', pushId).then(({ data }) => setMuted((data ?? []).length > 0))

    // Realtime subscription
    const channel = supabase
      .channel(`chat:${pushId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `push_id=eq.${pushId}`,
        },
        async (payload) => {
          // Fetch with sender join for the new message
          const { data } = await supabase
            .from('messages')
            .select('*, sender:profiles!sender_id(phone, display_name)')
            .eq('id', payload.new.id)
            .single()
          if (data) {
            setMessages((prev) => (prev.some((m) => m.id === (data as Message).id) ? prev : [...prev, data as Message]))
          }
        }
      )
      .subscribe()

    // Fallback in case the live connection drops: refresh every few seconds while the chat is open.
    const poll = setInterval(loadMessages, 6000)

    return () => {
      clearInterval(poll)
      supabase.removeChannel(channel)
    }
  }, [pushId, loadPush, loadMessages])

  const handleSend = async () => {
    const content = text.trim()
    if (!content || !currentUserId || sending) return

    setSending(true)
    setText('')
    const { error } = await supabase.from('messages').insert({
      push_id: pushId,
      sender_id: currentUserId,
      content,
    })
    if (error) {
      setText(content) // keep what they typed so nothing is lost
      Alert.alert('Message not sent', 'Check your connection and try again.')
    } else {
      await loadMessages() // do not depend on the live connection to show our own message
    }
    setSending(false)
  }

  const onMessageMenu = (m: Message, name: string) => {
    Alert.alert(name, undefined, [
      {
        text: 'Report message',
        onPress: () =>
          Alert.alert('Why are you reporting this?', undefined, [
            ...['Spam', 'Harassment or abuse', 'Something else'].map((reason) => ({
              text: reason,
              onPress: async () => {
                const ok = await reportUser({ targetUserId: m.sender_id, messageId: m.id, reason })
                Alert.alert(ok ? 'Reported' : 'Could not report', ok ? 'Thanks. We will take a look.' : 'Please try again.')
              },
            })),
            { text: 'Cancel', style: 'cancel' as const },
          ]),
      },
      {
        text: `Block ${name}`,
        style: 'destructive',
        onPress: async () => {
          const ok = await blockUser(m.sender_id)
          if (ok) {
            setMessages((prev) => prev.filter((x) => x.sender_id !== m.sender_id))
            Alert.alert('Blocked', `You will no longer see messages from ${name}.`)
          }
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ])
  }

  const renderMessage = ({ item, index }: { item: Message; index: number }) => {
    if (item.kind === 'system') {
      return (
        <View style={{ alignItems: 'center', paddingVertical: 6 }}>
          <Text style={{ fontFamily: fonts.mono, fontSize: 11, color: colors.muted }}>{item.content}</Text>
        </View>
      )
    }
    const isMe = item.sender_id === currentUserId
    const prev = index > 0 ? messages[index - 1] : null
    const showSender =
      !isMe && (prev === null || prev.sender_id !== item.sender_id)
    const senderName =
      item.sender?.display_name || item.sender?.phone || '?'

    return (
      <View style={[styles.msgRow, isMe && styles.msgRowMe]}>
        {showSender && !isMe && (
          <Text style={styles.msgSender}>{senderName}</Text>
        )}
        <TouchableOpacity
          activeOpacity={0.9}
          disabled={isMe}
          onLongPress={() => onMessageMenu(item, senderName)}
          style={[styles.bubble, isMe && styles.bubbleMe]}
        >
          <Text style={[styles.bubbleText, isMe && styles.bubbleTextMe]}>
            {item.content}
          </Text>
        </TouchableOpacity>
        <Text style={[styles.msgTime, isMe && styles.msgTimeMe]}>
          {formatTime(item.created_at)}
        </Text>
      </View>
    )
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} activeOpacity={0.6}>
          <Text style={styles.back}>←</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {question}
        </Text>
        <TouchableOpacity onPress={toggleMute} activeOpacity={0.6}>
          <Text style={styles.headerTitle}>{muted ? 'unmute' : 'mute'}</Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
        {/* Messages */}
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(m) => m.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.messageList}
          onContentSizeChange={() =>
            listRef.current?.scrollToEnd({ animated: true })
          }
          ListEmptyComponent={
            <View style={styles.emptyChat}>
              <Text style={styles.emptyChatText}>say something.</Text>
            </View>
          }
        />

        {/* Input */}
        <SafeAreaView edges={['bottom']} style={styles.inputWrapper}>
          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={text}
              onChangeText={setText}
              placeholder="message..."
              placeholderTextColor={colors.subtle}
              multiline
              returnKeyType="send"
              blurOnSubmit={false}
              onSubmitEditing={handleSend}
            />
            <TouchableOpacity
              style={[styles.sendBtn, !text.trim() && styles.sendBtnDisabled]}
              onPress={handleSend}
              disabled={!text.trim() || sending}
              activeOpacity={0.8}
            >
              <Text style={styles.sendBtnText}>→</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.black,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: spacing.md,
  },
  back: {
    fontFamily: fonts.mono,
    fontSize: 20,
    color: colors.subtle,
  },
  headerTitle: {
    flex: 1,
    fontFamily: fonts.monoBold,
    fontSize: 13,
    color: colors.white,
    letterSpacing: -0.3,
  },
  messageList: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    gap: spacing.sm,
    flexGrow: 1,
  },
  emptyChat: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: spacing.xxxl,
  },
  emptyChatText: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.muted,
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  msgRow: {
    alignItems: 'flex-start',
    marginBottom: spacing.xs,
  },
  msgRowMe: {
    alignItems: 'flex-end',
  },
  msgSender: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.muted,
    letterSpacing: 0.5,
    marginBottom: 3,
    marginLeft: 2,
  },
  bubble: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderBottomLeftRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    maxWidth: '80%',
    borderWidth: 1,
    borderColor: colors.border,
  },
  bubbleMe: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
    borderBottomLeftRadius: radius.lg,
    borderBottomRightRadius: radius.sm,
  },
  bubbleText: {
    fontFamily: fonts.sans,
    fontSize: 14,
    color: colors.white,
    lineHeight: 20,
  },
  bubbleTextMe: {
    color: colors.black,
  },
  msgTime: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.subtle,
    marginTop: 3,
    marginLeft: 2,
  },
  msgTimeMe: {
    marginLeft: 0,
    marginRight: 2,
  },
  inputWrapper: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.black,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  input: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontFamily: fonts.sans,
    fontSize: 14,
    color: colors.white,
    maxHeight: 120,
    lineHeight: 20,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    backgroundColor: colors.dim,
  },
  sendBtnText: {
    fontFamily: fonts.monoBold,
    fontSize: 16,
    color: colors.black,
    lineHeight: 20,
  },
})
