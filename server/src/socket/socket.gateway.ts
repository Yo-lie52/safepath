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

interface LocationPayload {
  sessionId: string
  latitude: number
  longitude: number
  accuracy?: number
}

@WebSocketGateway({
  cors: { origin: process.env.CLIENT_URL },
})
export class SocketGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server

  // Track which socket belongs to which user
  private connectedUsers = new Map<string, string>() // socketId -> userId

  constructor(
    private jwt: JwtService,
    private prisma: PrismaService,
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
      client.emit('session_masked', { message: 'Approaching destination, tracking ended' })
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

  // Attention check — Shadow confirms they are watching
  @SubscribeMessage('attention_check')
  handleAttentionCheck(
    @MessageBody() data: { sessionId: string },
    @ConnectedSocket() client: Socket,
  ) {
    // Broadcast to Walker that Shadow is still watching
    client.to(data.sessionId).emit('shadow_active', {
      timestamp: new Date().toISOString(),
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

    // Check route deviation if planned route has waypoints
    if (route?.checkpointLat && route?.checkpointLng) {
      const deviation = this.haversine(
        data.latitude, data.longitude,
        route.checkpointLat, route.checkpointLng,
      )
      if (deviation > 80) {
        this.server.to(data.sessionId).emit('anomaly_alert', {
          type: 'ROUTE_DEVIATION',
          message: 'Walker has deviated more than 80m from planned route',
          deviation: Math.round(deviation),
          timestamp: new Date().toISOString(),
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
          timestamp: new Date().toISOString(),
        })
      }
    }
  }
}