/**
 * Message data hooks: TanStack Query manages the list and detail caches;
 * a socket-pushed message:new event invalidates the list (refetch) and shows a toast.
 */
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { deleteMessage, getMessage, listMessages, setMessageSeen } from '@/lib/api'
import { getSocket, onNewMessage } from '@/lib/socket'

/** List query key (used for invalidation) */
export const MESSAGES_KEY = ['messages'] as const

/** Message list (first page; 50 messages is plenty for disposable mail) */
export function useMessageList(enabled: boolean) {
  return useQuery({
    queryKey: MESSAGES_KEY,
    queryFn: () => listMessages(),
    enabled,
  })
}

/** Single message detail */
export function useMessageDetail(id: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['messages', id],
    queryFn: () => getMessage(id as string),
    enabled: enabled && id !== null,
  })
}

/** Subscribe to realtime new messages: invalidate the list + system notification + toast */
export function useRealtimeMessages(enabled: boolean): void {
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!enabled) return
    return onNewMessage((summary) => {
      // New message → refetch the list immediately
      void queryClient.invalidateQueries({ queryKey: MESSAGES_KEY })
      const who = summary.from.name ?? summary.from.address
      toast(`新邮件来自 ${who}`, { description: summary.subject ?? '（无主题）' })
      // Browser notification (when the user granted permission); the permission
      // request is triggered separately by page interaction
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(`新邮件来自 ${who}`, { body: summary.subject ?? '（无主题）' })
      }
    })
  }, [enabled, queryClient])
}

/**
 * Live socket connection state (for the header badge). Tracks the socket's
 * connect/disconnect lifecycle so the UI can show when realtime push is
 * unavailable and socket.io is reconnecting.
 *
 * `token` participates in the effect dependencies: switching accounts replaces
 * the module-level socket instance, and the listeners must rebind to the new
 * one (otherwise the badge stays "reconnecting" until a full reload).
 */
export function useRealtimeStatus(enabled: boolean, token: string | null): boolean {
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    if (!enabled) return
    const socket = getSocket()
    if (socket === null) return
    const update = (): void => setConnected(socket.connected)
    update()
    socket.on('connect', update)
    socket.on('disconnect', update)
    return () => {
      socket.off('connect', update)
      socket.off('disconnect', update)
    }
  }, [enabled, token])

  return connected
}

/** Mark seen */
export function useMarkSeen() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, seen }: { id: string; seen: boolean }) => setMessageSeen(id, seen),
    onSuccess: (detail) => {
      // Write the response straight into the cache, saving a GET
      queryClient.setQueryData(['messages', detail.id], detail)
      void queryClient.invalidateQueries({ queryKey: MESSAGES_KEY })
    },
    onError: (err: Error) => toast.error(`标记失败：${err.message}`),
  })
}

/** Delete a message */
export function useDeleteMessage(onDeleted?: () => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteMessage(id),
    onSuccess: () => {
      toast.success('邮件已删除')
      void queryClient.invalidateQueries({ queryKey: MESSAGES_KEY })
      onDeleted?.()
    },
    onError: (err: Error) => toast.error(`删除失败：${err.message}`),
  })
}
