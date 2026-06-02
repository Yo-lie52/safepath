import { Controller, Post, Get, Patch, Param, Body, UseGuards, Request } from '@nestjs/common'
import { SessionsService } from './sessions.service'
import { JwtAuthGuard } from '../auth/jwt-auth.guard'

@UseGuards(JwtAuthGuard)
@Controller('sessions')
export class SessionsController {
  constructor(private sessions: SessionsService) {}

  // Walker creates a session
  @Post()
  create(@Request() req, @Body() body: { plannedRoute?: object }) {
    return this.sessions.createSession(req.user.id, body.plannedRoute)
  }

  // Browse pending sessions (Shadow)
  @Get('pending')
  getPending() {
    return this.sessions.getPendingSessions()
  }

  @Get('active')
  getActive(@Request() req) {
    return this.sessions.getActiveSession(req.user.id)
  }

  // Get user's own sessions
  @Get('mine')
  getMine(@Request() req) {
    return this.sessions.getUserSessions(req.user.id)
  }

  @Get('contacts/emergency')
  getContacts(@Request() req) {
    return this.sessions.getEmergencyContacts(req.user.id)
  }

  @Post('contacts/emergency')
  saveContacts(
    @Request() req,
    @Body() body: { contacts: { id?: string; name: string; phone: string; email?: string }[] },
  ) {
    return this.sessions.saveEmergencyContacts(req.user.id, body.contacts ?? [])
  }

  @Get('admin/users')
  getAdminUsers(@Request() req) {
    return this.sessions.getAdminUsers(req.user.id)
  }

  @Patch('admin/users/:id/verify')
  verifyUser(
    @Param('id') id: string,
    @Request() req,
    @Body() body: { verified: boolean },
  ) {
    return this.sessions.verifyUser(req.user.id, id, Boolean(body.verified))
  }

  // Get single session
  @Get(':id')
  getOne(@Param('id') id: string) {
    return this.sessions.getSession(id)
  }

  // Shadow accepts session
  @Patch(':id/accept')
  accept(@Param('id') id: string, @Request() req) {
    return this.sessions.acceptSession(id, req.user.id)
  }

  // End session
  @Patch(':id/end')
  end(@Param('id') id: string, @Request() req) {
    return this.sessions.endSession(id, req.user.id)
  }

  // Walker rates Shadow after session
  @Post(':id/rate-shadow')
  rateShadow(
    @Param('id') id: string,
    @Request() req,
    @Body() body: { score: number; feedback?: string },
  ) {
    return this.sessions.rateShadow(id, req.user.id, body)
  }
}
