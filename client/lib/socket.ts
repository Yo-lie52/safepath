import { io, Socket } from 'socket.io-client'

let socket: Socket | null = null

const getServerURL = () => {
  if (typeof window === 'undefined') return process.env.NEXT_PUBLIC_API_URL!
  const hostname = window.location.hostname
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return process.env.NEXT_PUBLIC_API_URL!
  }
  return process.env.NEXT_PUBLIC_PHONE_API_URL!
}

export const getSocket = (): Socket => {
  if (!socket) {
    const token = localStorage.getItem('token')
    socket = io(getServerURL(), {
      auth: { token },
      transports: ['websocket'],
      autoConnect: false,
    })
  }
  return socket
}

export const connectSocket = (): Socket => {
  const s = getSocket()
  if (!s.connected) s.connect()
  return s
}

export const disconnectSocket = () => {
  if (socket?.connected) {
    socket.disconnect()
    socket = null
  }
}