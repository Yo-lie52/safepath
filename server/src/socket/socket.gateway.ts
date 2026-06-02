import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets'
import { Server, Socket } from 'socket.io'
import { JwtService } from '@nestjs/jwt'
import { PrismaService } from '../prisma/prisma.service'
import { EmergencyNotifierService } from './emergency-notifier.service'

interface LocationPayload {
  sessionId: string
  latitude: number
  longitude: number
  accuracy?: number
  batteryLevel?: number
}

interface AlertPayload {
  sessionId: string
  type: string
  message: string
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
}

@WebSocketGateway({
  cors: { origin: process.env.CLIENT_URL },
})
export class SocketGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server

  // Track which socket belongs to which user
  private connectedUsers = new Map<string, string>() // socketId -> userId
  private sessionWatchdogs = new Map<string, NodeJS.Timeout>()
  private lowBatteryAlerts = new Set<string>()

  constructor(
    private jwt: JwtService,
    private prisma: PrismaService,
    private emergencyNotifier: EmergencyNotifierService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const token = client.handshake.auth?.token
      if (!token) return client.disconnect()

      const payload = this.jwt.verify(token) as { sub: string }
      this.connectedUsers.set(client.id, payload.sub)
      console.log(`User ${payload.sub} connected via WebSocket`)
    } catch {
      client.disconnect()
    }
  }

  handleDisconnect(client: Socket) {
    const userId = this.connectedUsers.get(client.id)
    this.connectedUsers.delete(client.id)
    console.log(`User ${userId} disconnected`)
  }

  // Walker or Shadow joins a session room
  @SubscribeMessage('join_session')
  async handleJoinSession(
    @MessageBody() data: { sessionId: string },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.connectedUsers.get(client.id)
    if (!userId) return

    const session = await this.prisma.session.findUnique({
      where: { id: data.sessionId },
    })
    if (!session) return client.emit('error', { message: 'Session not found' })
    if (session.walkerId !== userId && session.shadowId !== userId) {
      return client.emit('error', { message: 'Not part of this session' })
    }

    client.join(data.sessionId)
    client.emit('joined_session', { sessionId: data.sessionId })
    console.log(`User ${userId} joined session room ${data.sessionId}`)
  }

  // Walker sends GPS location
  @SubscribeMessage('location_update')
  async handleLocationUpdate(
    @MessageBody() data: LocationPayload,
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.connectedUsers.get(client.id)
    if (!userId) return

    // Verify this user is the walker of this session
    const session = await this.prisma.session.findUnique({
      where: { id: data.sessionId },
    })
    if (!session || session.walkerId !== userId) return
    if (session.status !== 'ACTIVE') return

    this.refreshSignalWatchdog(data.sessionId)

    // Save to database
    await this.prisma.locationLog.create({
      data: {
        sessionId: data.sessionId,
        latitude: data.latitude,
        longitude: data.longitude,
        accuracy: data.accuracy,
      },
    })

    // Check destination masking — stop broadcasting 100m before destination
    const masked = await this.checkDestinationMask(session, data)
    if (masked) {
      this.clearSignalWatchdog(data.sessionId)
      this.lowBatteryAlerts.delete(data.sessionId)
      this.server.to(data.sessionId).emit('session_masked', {
        message: 'Approaching destination, tracking ended',
      })
      await this.prisma.session.update({
        where: { id: data.sessionId },
        data: { status: 'COMPLETED', endedAt: new Date() },
      })
      return
    }

    // Broadcast to Shadow only
    client.to(data.sessionId).emit('location_update', {
      latitude: data.latitude,
      longitude: data.longitude,
      accuracy: data.accuracy,
      timestamp: new Date().toISOString(),
    })

    // Run anomaly detection
    await this.checkAnomalies(data, session, client)
  }

  // Walker sends device health alongside GPS stream
  @SubscribeMessage('device_status')
  async handleDeviceStatus(
    @MessageBody() data: { sessionId: string; batteryLevel?: number },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.connectedUsers.get(client.id)
    if (!userId) return

    const session = await this.prisma.session.findUnique({
      where: { id: data.sessionId },
    })
    if (!session || session.walkerId !== userId || session.status !== 'ACTIVE') return

    await this.checkBattery(data.sessionId, data.batteryLevel)
  }

  // Attention check — Shadow confirms they are watching
  @SubscribeMessage('attention_check')
  handleAttentionCheck(
    @MessageBody() data: { sessionId: string },
    @ConnectedSocket() client: Socket,
  ) {
    client.emit('attention_ping', {
      type: 'ATTENTION_PING',
      message: 'Confirm you are still watching this session',
      priority: 'MEDIUM',
      timestamp: new Date().toISOString(),
    })
  }

  @SubscribeMessage('attention_ack')
  handleAttentionAck(
    @MessageBody() data: { sessionId: string },
    @ConnectedSocket() client: Socket,
  ) {
    client.to(data.sessionId).emit('shadow_active', {
      timestamp: new Date().toISOString(),
    })
  }

  @SubscribeMessage('sos_trigger')
  async handleSosTrigger(
    @MessageBody() data: { sessionId: string; latitude?: number; longitude?: number },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.connectedUsers.get(client.id)
    if (!userId) return

    const session = await this.prisma.session.findUnique({
      where: { id: data.sessionId },
      include: { walker: { select: { fullName: true } } },
    }) as any
    if (!session || session.walkerId !== userId) return

    const alert: AlertPayload = {
      sessionId: data.sessionId,
      type: 'SOS_TRIGGER',
      message: 'Walker triggered SOS. Dispatch escalation should start now.',
      priority: 'CRITICAL',
    }

    await this.recordAlert({
      ...alert,
      latitude: data.latitude,
      longitude: data.longitude,
      dispatchNote: 'Notify saved emergency contacts and escalate to local response if unacknowledged.',
    })

    const notifications = await this.emergencyNotifier.notifySosContacts({
      sessionId: data.sessionId,
      walkerId: session.walkerId,
      walkerName: session.walker?.fullName,
      latitude: data.latitude,
      longitude: data.longitude,
    })

    this.server.to(data.sessionId).emit('anomaly_alert', {
      type: alert.type,
      message: alert.message,
      priority: alert.priority,
      latitude: data.latitude,
      longitude: data.longitude,
      notifications,
      timestamp: new Date().toISOString(),
    })

    await this.prisma.session.update({
      where: { id: data.sessionId },
      data: { status: 'FLAGGED' },
    })
  }

  @SubscribeMessage('quick_message')
  async handleQuickMessage(
    @MessageBody() data: { sessionId: string; message: string },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.connectedUsers.get(client.id)
    if (!userId || !data.message?.trim()) return

    const session = await this.prisma.session.findUnique({
      where: { id: data.sessionId },
    })
    if (!session || (session.walkerId !== userId && session.shadowId !== userId)) return

    const saved = await this.prisma.sessionMessage.create({
      data: {
        sessionId: data.sessionId,
        senderId: userId,
        message: data.message.trim().slice(0, 240),
      },
    })

    this.server.to(data.sessionId).emit('quick_message', {
      id: saved.id,
      sessionId: saved.sessionId,
      senderId: saved.senderId,
      message: saved.message,
      timestamp: saved.createdAt.toISOString(),
    })
  }

  // Haversine formula — distance between two GPS points in metres
  private haversine(
    lat1: number, lon1: number,
    lat2: number, lon2: number,
  ): number {
    const R = 6371000
    const toRad = (x: number) => (x * Math.PI) / 180
    const dLat = toRad(lat2 - lat1)
    const dLon = toRad(lon2 - lon1)
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  }

  // Destination masking — stop tracking 100m before destination
  private async checkDestinationMask(session: any, data: LocationPayload): Promise<boolean> {
    const route = session.plannedRoute as any
    if (!route?.endLat || !route?.endLng) return false

    const distance = this.haversine(
      data.latitude, data.longitude,
      route.endLat, route.endLng,
    )
    return distance <= 100
  }

  // Anomaly detection
  private async checkAnomalies(data: LocationPayload, session: any, client: Socket) {
    const route = session.plannedRoute as any

    await this.checkBattery(data.sessionId, data.batteryLevel)

    // Check route deviation against the planned route corridor
    if (route?.startLat && route?.startLng && route?.endLat && route?.endLng) {
      const deviation = this.distanceFromRouteMeters(
        data.latitude,
        data.longitude,
        route.startLat,
        route.startLng,
        route.endLat,
        route.endLng,
      )
      if (deviation > 80) {
        this.server.to(data.sessionId).emit('anomaly_alert', {
          type: 'ROUTE_DEVIATION',
          message: 'Walker has deviated more than 80m from planned route',
          priority: 'HIGH',
          deviation: Math.round(deviation),
          timestamp: new Date().toISOString(),
        })
        await this.recordAlert({
          sessionId: data.sessionId,
          type: 'ROUTE_DEVIATION',
          message: 'Walker has deviated more than 80m from planned route',
          priority: 'HIGH',
        })
        await this.prisma.session.update({
          where: { id: data.sessionId },
          data: { status: 'FLAGGED' },
        })
      }
    }

    // Check for prolonged stop — last 5 logs at same position
    const recentLogs = await this.prisma.locationLog.findMany({
      where: { sessionId: data.sessionId },
      orderBy: { recordedAt: 'desc' },
      take: 5,
    })

    if (recentLogs.length === 5) {
      const allSame = recentLogs.every(log => {
        const dist = this.haversine(log.latitude, log.longitude, data.latitude, data.longitude)
        return dist < 10
      })
      if (allSame) {
        this.server.to(data.sessionId).emit('anomaly_alert', {
          type: 'PROLONGED_STOP',
          message: 'Walker has not moved for an extended period',
          priority: 'HIGH',
          timestamp: new Date().toISOString(),
        })
        await this.recordAlert({
          sessionId: data.sessionId,
          type: 'PROLONGED_STOP',
          message: 'Walker has not moved for an extended period',
          priority: 'HIGH',
        })
      }
    }
  }

  private async checkBattery(sessionId: string, batteryLevel?: number) {
    if (batteryLevel === undefined || batteryLevel === null) return
    if (batteryLevel <= 15 && !this.lowBatteryAlerts.has(sessionId)) {
      this.lowBatteryAlerts.add(sessionId)
      await this.recordAlert({
        sessionId,
        type: 'LOW_BATTERY',
        message: `Walker's battery is low (${Math.round(batteryLevel)}%)`,
        priority: 'MEDIUM',
      })
      this.server.to(sessionId).emit('anomaly_alert', {
        type: 'LOW_BATTERY',
        message: `Walker's battery is low (${Math.round(batteryLevel)}%)`,
        priority: 'MEDIUM',
        batteryLevel: Math.round(batteryLevel),
        timestamp: new Date().toISOString(),
      })
    }
  }

  private refreshSignalWatchdog(sessionId: string) {
    this.clearSignalWatchdog(sessionId)
    const timeout = setTimeout(async () => {
      const session = await this.prisma.session.findUnique({
        where: { id: sessionId },
      })
      if (!session || session.status !== 'ACTIVE') {
        this.clearSignalWatchdog(sessionId)
        return
      }

      this.server.to(sessionId).emit('anomaly_alert', {
        type: 'SIGNAL_LOSS',
        message: 'Walker signal has been silent for more than 45 seconds',
        priority: 'HIGH',
        timestamp: new Date().toISOString(),
      })
      await this.recordAlert({
        sessionId,
        type: 'SIGNAL_LOSS',
        message: 'Walker signal has been silent for more than 45 seconds',
        priority: 'HIGH',
      })
      await this.prisma.session.update({
        where: { id: sessionId },
        data: { status: 'FLAGGED' },
      })
      this.lowBatteryAlerts.delete(sessionId)
      this.clearSignalWatchdog(sessionId)
    }, 45000)
    this.sessionWatchdogs.set(sessionId, timeout)
  }

  private clearSignalWatchdog(sessionId: string) {
    const timeout = this.sessionWatchdogs.get(sessionId)
    if (timeout) clearTimeout(timeout)
    this.sessionWatchdogs.delete(sessionId)
  }

  private async recordAlert(data: {
    sessionId: string
    type: string
    message: string
    priority?: string
    latitude?: number
    longitude?: number
    dispatchNote?: string
  }) {
    await this.prisma.sessionAlert.create({
      data: {
        sessionId: data.sessionId,
        type: data.type,
        message: data.message,
        priority: data.priority ?? 'MEDIUM',
        latitude: data.latitude,
        longitude: data.longitude,
        dispatchNote: data.dispatchNote,
      },
    }).catch(() => undefined)
  }

  private distanceFromRouteMeters(
    lat: number,
    lon: number,
    startLat: number,
    startLon: number,
    endLat: number,
    endLon: number,
  ) {
    const R = 6371000
    const toRad = (x: number) => (x * Math.PI) / 180
    const originLat = toRad(startLat)
    const toXY = (pointLat: number, pointLon: number) => ({
      x: toRad(pointLon - startLon) * Math.cos(originLat) * R,
      y: toRad(pointLat - startLat) * R,
    })

    const p = toXY(lat, lon)
    const a = { x: 0, y: 0 }
    const b = toXY(endLat, endLon)
    const ab = { x: b.x - a.x, y: b.y - a.y }
    const abLengthSquared = ab.x ** 2 + ab.y ** 2
    if (abLengthSquared === 0) return this.haversine(lat, lon, startLat, startLon)

    const t = Math.max(0, Math.min(1, (p.x * ab.x + p.y * ab.y) / abLengthSquared))
    const closest = { x: a.x + ab.x * t, y: a.y + ab.y * t }
    return Math.sqrt((p.x - closest.x) ** 2 + (p.y - closest.y) ** 2)
  }
}
