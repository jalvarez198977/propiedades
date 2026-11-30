import { Controller, Get, Post, Patch, Param, UseGuards, Request, Logger, BadRequestException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../shared/infrastructure/guards/jwt-auth.guard';
import { NotificationRepository } from './notification.repository';
import { CheckExpirationsCron } from '../application/check-expirations.cron';
import { PrismaService } from '../../../shared/infrastructure/prisma.service';
import { ResendEmailService } from '../../../shared/infrastructure/email/resend-email.service';

@ApiTags('Notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationController {
  private readonly logger = new Logger(NotificationController.name);

  constructor(
    private readonly notificationRepo: NotificationRepository,
    private readonly checkExpirationsCron: CheckExpirationsCron,
    private readonly prisma: PrismaService,
    private readonly emailService: ResendEmailService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Obtener mis notificaciones recientes' })
  async findAll(@Request() req: any) {
    const notifications = await this.notificationRepo.findAllByUserId(req.user.id);
    const unreadCount = await this.notificationRepo.countUnread(req.user.id);
    return { notifications, unreadCount };
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Marcar una notificación como leída' })
  async readOne(@Param('id') id: string) {
    await this.notificationRepo.markAsRead(id);
    return { success: true };
  }

  @Patch('read-all')
  @ApiOperation({ summary: 'Marcar todas como leídas' })
  async readAll(@Request() req: any) {
    await this.notificationRepo.markAllAsRead(req.user.id);
    return { success: true };
  }

  @Post('trigger-cron')
  @ApiOperation({ summary: 'Ejecutar manualmente el cron de notificaciones (testing)' })
  async triggerCron() {
    this.logger.log('Manual cron trigger requested');
    await this.checkExpirationsCron.handleCron();
    return { success: true, message: 'Cron ejecutado manualmente. Revisa los logs y correos.' };
  }

  @Post('contributions/send-email')
  @ApiOperation({ summary: 'Enviar recordatorio de contribuciones al correo del usuario' })
  async sendContributionsEmail(@Request() req: any) {
    const user = await this.prisma.user.findUnique({
      where: { id: req.user.id },
    });

    if (!user || !user.email) {
      throw new BadRequestException('Usuario o correo no encontrado');
    }

    const headerOrgId = req.headers['x-organization-id'] as string;
    let targetOrgId = headerOrgId;

    if (!targetOrgId) {
      const membership = await this.prisma.organizationMember.findFirst({
        where: { userId: user.id },
        orderBy: { createdAt: 'asc' },
      });
      if (membership) {
        targetOrgId = membership.organizationId;
      }
    }

    let properties = [];
    if (targetOrgId) {
      properties = await this.prisma.property.findMany({
        where: {
          organizationId: targetOrgId,
          isActive: true,
        },
        orderBy: { name: 'asc' },
      });
    } else {
      const memberships = await this.prisma.organizationMember.findMany({
        where: { userId: user.id },
      });
      const orgIds = memberships.map(m => m.organizationId);
      properties = await this.prisma.property.findMany({
        where: {
          isActive: true,
          OR: [
            { organizationId: { in: orgIds } },
            { userId: user.id },
          ],
        },
        orderBy: { name: 'asc' },
      });
    }

    const now = new Date();
    const currentYear = now.getFullYear();

    const cuotas = [
      { number: '1.ª Cuota', monthName: 'Abril', monthIndex: 3, day: 30 },
      { number: '2.ª Cuota', monthName: 'Junio', monthIndex: 5, day: 30 },
      { number: '3.ª Cuota', monthName: 'Septiembre', monthIndex: 8, day: 30 },
      { number: '4.ª Cuota', monthName: 'Noviembre', monthIndex: 10, day: 30 },
    ];

    let currentCuota = cuotas.find(c => now.getMonth() === c.monthIndex);
    if (!currentCuota) {
      currentCuota = cuotas.find(c => c.monthIndex >= now.getMonth()) || cuotas[0];
    }

    const withRolCount = properties.filter(p => !!p.rol && p.rol.trim() !== '').length;

    const rowsHtml = properties.map(p => `
      <tr>
        <td style="padding: 12px 16px; border-bottom: 1px solid #f1f5f9; font-weight: 700; color: #1e293b;">${p.name || p.address}</td>
        <td style="padding: 12px 16px; border-bottom: 1px solid #f1f5f9; color: #64748b;">${p.address} ${p.city ? `• ${p.city.toUpperCase()}` : ''}</td>
        <td style="padding: 12px 16px; border-bottom: 1px solid #f1f5f9;">
          ${p.rol ? `<span style="font-family: monospace; font-weight: 800; background: #e0e7ff; color: #3730a3; padding: 4px 8px; border-radius: 4px; font-size: 13px;">${p.rol}</span>` : '<span style="color: #ef4444; font-size: 12px; font-weight: 600;">Sin ROL</span>'}
        </td>
      </tr>
    `).join('');

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #1e293b; max-width: 650px; margin: 0 auto; padding: 20px; background-color: #f8fafc; }
          .card { background: #ffffff; border-radius: 12px; padding: 30px; border: 1px solid #e2e8f0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
          .header { text-align: center; margin-bottom: 25px; }
          .title { color: #4338ca; font-size: 22px; font-weight: 800; margin: 0 0 6px 0; }
          .badge { display: inline-block; background: #fee2e2; color: #dc2626; font-weight: 700; padding: 4px 12px; border-radius: 6px; font-size: 13px; margin-top: 6px; }
          .table-container { margin: 25px 0; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; }
          table { width: 100%; border-collapse: collapse; text-align: left; font-size: 14px; }
          th { background: #f1f5f9; padding: 12px 16px; font-weight: 700; color: #475569; border-bottom: 1px solid #e2e8f0; }
          .cta-btn { display: inline-block; background: #4f46e5; color: #ffffff !important; text-decoration: none; padding: 14px 28px; border-radius: 8px; font-weight: 700; font-size: 15px; margin: 15px 0; }
          .instructions { background: #f8fafc; border-left: 4px solid #4f46e5; padding: 15px; border-radius: 4px; font-size: 13px; color: #475569; margin-top: 20px; }
          .footer { font-size: 12px; color: #94a3b8; text-align: center; margin-top: 25px; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="header">
            <h2 style="color: #4f46e5; margin: 0 0 10px 0;">Yagnam Propiedades</h2>
            <div class="title">🏛️ Recordatorio de Contribuciones</div>
            <div style="color: #64748b; font-size: 15px;">${currentCuota.number} (${currentCuota.monthName} ${currentYear})</div>
            <div class="badge">Vencimiento legal: 30 de ${currentCuota.monthName}</div>
          </div>

          <p>Hola <strong>${user.fullName}</strong>,</p>
          <p>Te enviamos el resumen de tus propiedades para el pago de la <strong>${currentCuota.number} de Contribuciones de Bienes Raíces</strong>. Tienes <strong>${withRolCount} propiedades con ROL SII</strong> listas para consultar y pagar en Tesorería General de la República (TGR):</p>

          <div class="table-container">
            <table>
              <thead>
                <tr>
                  <th>Propiedad</th>
                  <th>Dirección</th>
                  <th>ROL SII</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </div>

          <div style="text-align: center; margin: 25px 0;">
            <a href="https://www.tgr.cl/pago-de-contribuciones/" class="cta-btn" target="_blank">
              🏛️ Ir al Portal de Pago en TGR.cl
            </a>
          </div>

          <div class="instructions">
            <strong>¿Cómo pagar en TGR?</strong><br>
            1. Haz clic en el botón superior para ingresar a <a href="https://www.tgr.cl/pago-de-contribuciones/" target="_blank">tgr.cl</a>.<br>
            2. Ingresa la <strong>Comuna</strong> (ej: Ovalle) y el <strong>ROL</strong> de la propiedad correspondiente.<br>
            3. Verás el monto en pesos actualizado y podrás pagar en línea vía WebPay, transferencia o tarjetas bancarias.
          </div>

          <div class="footer">
            Este recordatorio fue enviado desde tu panel de Yagnam Propiedades.
          </div>
        </div>
      </body>
      </html>
    `;

    await this.emailService.send({
      to: user.email,
      subject: `🏛️ Contribuciones ${currentCuota.number} (${currentCuota.monthName}) - Resumen de ROLes para Pago`,
      html,
    });

    return { success: true, email: user.email };
  }

  @Post('garbage-tax/send-email')
  @ApiOperation({ summary: 'Enviar recordatorio de derechos de aseo al correo del usuario' })
  async sendGarbageTaxEmail(@Request() req: any) {
    const user = await this.prisma.user.findUnique({
      where: { id: req.user.id },
    });

    if (!user || !user.email) {
      throw new BadRequestException('Usuario o correo no encontrado');
    }

    const headerOrgId = req.headers['x-organization-id'] as string;
    let targetOrgId = headerOrgId;

    if (!targetOrgId) {
      const membership = await this.prisma.organizationMember.findFirst({
        where: { userId: user.id },
        orderBy: { createdAt: 'asc' },
      });
      if (membership) {
        targetOrgId = membership.organizationId;
      }
    }

    let properties = [];
    if (targetOrgId) {
      properties = await this.prisma.property.findMany({
        where: {
          organizationId: targetOrgId,
          isActive: true,
        },
        orderBy: { name: 'asc' },
      });
    } else {
      const memberships = await this.prisma.organizationMember.findMany({
        where: { userId: user.id },
      });
      const orgIds = memberships.map(m => m.organizationId);
      properties = await this.prisma.property.findMany({
        where: {
          isActive: true,
          OR: [
            { organizationId: { in: orgIds } },
            { userId: user.id },
          ],
        },
        orderBy: { name: 'asc' },
      });
    }

    const now = new Date();
    const currentYear = now.getFullYear();

    const cuotas = [
      { number: '1.ª Cuota', monthName: 'Mayo', monthIndex: 4, day: 31 },
      { number: '2.ª Cuota', monthName: 'Julio', monthIndex: 6, day: 31 },
      { number: '3.ª Cuota', monthName: 'Septiembre', monthIndex: 8, day: 30 },
      { number: '4.ª Cuota', monthName: 'Noviembre', monthIndex: 10, day: 30 },
    ];

    let currentCuota = cuotas.find(c => now.getMonth() === c.monthIndex);
    if (!currentCuota) {
      currentCuota = cuotas.find(c => c.monthIndex >= now.getMonth()) || cuotas[0];
    }

    const withRolCount = properties.filter(p => !!p.rol && p.rol.trim() !== '').length;

    const rowsHtml = properties.map(p => `
      <tr>
        <td style="padding: 12px 16px; border-bottom: 1px solid #f1f5f9; font-weight: 700; color: #1e293b;">${p.name || p.address}</td>
        <td style="padding: 12px 16px; border-bottom: 1px solid #f1f5f9; color: #64748b;">${p.address} ${p.city ? `• ${p.city.toUpperCase()}` : ''}</td>
        <td style="padding: 12px 16px; border-bottom: 1px solid #f1f5f9;">
          ${p.rol ? `<span style="font-family: monospace; font-weight: 800; background: #dcfce7; color: #15803d; padding: 4px 8px; border-radius: 4px; font-size: 13px;">${p.rol}</span>` : '<span style="color: #ef4444; font-size: 12px; font-weight: 600;">Sin ROL</span>'}
        </td>
      </tr>
    `).join('');

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #1e293b; max-width: 650px; margin: 0 auto; padding: 20px; background-color: #f8fafc; }
          .card { background: #ffffff; border-radius: 12px; padding: 30px; border: 1px solid #e2e8f0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
          .header { text-align: center; margin-bottom: 25px; }
          .title { color: #15803d; font-size: 22px; font-weight: 800; margin: 0 0 6px 0; }
          .badge { display: inline-block; background: #dcfce7; color: #15803d; font-weight: 700; padding: 4px 12px; border-radius: 6px; font-size: 13px; margin-top: 6px; }
          .table-container { margin: 25px 0; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; }
          table { width: 100%; border-collapse: collapse; text-align: left; font-size: 14px; }
          th { background: #f1f5f9; padding: 12px 16px; font-weight: 700; color: #475569; border-bottom: 1px solid #e2e8f0; }
          .cta-btn { display: inline-block; background: #16a34a; color: #ffffff !important; text-decoration: none; padding: 14px 28px; border-radius: 8px; font-weight: 700; font-size: 15px; margin: 15px 0; }
          .instructions { background: #f8fafc; border-left: 4px solid #16a34a; padding: 15px; border-radius: 4px; font-size: 13px; color: #475569; margin-top: 20px; }
          .footer { font-size: 12px; color: #94a3b8; text-align: center; margin-top: 25px; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="header">
            <h2 style="color: #16a34a; margin: 0 0 10px 0;">Yagnam Propiedades</h2>
            <div class="title">🗑️ Derechos de Aseo Municipal (Basura)</div>
            <div style="color: #64748b; font-size: 15px;">${currentCuota.number} (${currentCuota.monthName} ${currentYear})</div>
            <div class="badge">Vencimiento municipal: ${currentCuota.day} de ${currentCuota.monthName}</div>
          </div>

          <p>Hola <strong>${user.fullName}</strong>,</p>
          <p>Te enviamos el resumen de tus propiedades para el pago de la <strong>${currentCuota.number} de Derechos de Aseo Municipal</strong>. Tienes <strong>${withRolCount} propiedades con ROL SII</strong> para pagar en la Municipalidad de Ovalle:</p>

          <div class="table-container">
            <table>
              <thead>
                <tr>
                  <th>Propiedad</th>
                  <th>Dirección</th>
                  <th>ROL SII</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </div>

          <div style="text-align: center; margin: 25px 0;">
            <a href="https://www.municipalidadovalle.cl/" class="cta-btn" target="_blank">
              🗑️ Ir al Portal de Pagos Municipalidad de Ovalle
            </a>
          </div>

          <div class="instructions">
            <strong>Información importante sobre el cobro de Aseo:</strong><br>
            • Si tu propiedad está <strong>afecta a Contribuciones</strong>, el aseo ya viene incluido dentro del cupón de TGR.<br>
            • Si tu propiedad está <strong>exenta de Contribuciones</strong>, debes pagar directamente en la <a href="https://www.municipalidadovalle.cl/" target="_blank">Municipalidad de Ovalle</a> ingresando el <strong>ROL de Avalúo SII</strong>.
          </div>

          <div class="footer">
            Este recordatorio fue enviado desde tu panel de Yagnam Propiedades.
          </div>
        </div>
      </body>
      </html>
    `;

    await this.emailService.send({
      to: user.email,
      subject: `🗑️ Derechos de Aseo ${currentCuota.number} (${currentCuota.monthName}) - Resumen de ROLes para Pago`,
      html,
    });

    return { success: true, email: user.email };
  }
}
