import { Module } from '@nestjs/common'
import { JwtModule } from '@nestjs/jwt'
import { ConfigModule, ConfigService } from '@nestjs/config'
import { SocketGateway } from './socket.gateway'
import { EmergencyNotifierService } from './emergency-notifier.service'

@Module({
  imports: [
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET')!,
      }),
      inject: [ConfigService],
    }),
  ],
  providers: [SocketGateway, EmergencyNotifierService],
})
export class SocketModule {}
