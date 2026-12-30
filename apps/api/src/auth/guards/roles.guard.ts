import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import type { CurrentUserData } from '../decorators/current-user.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user: CurrentUserData }>();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException('User not authenticated');
    }

    if (user.isSuperAdmin || user.isAdmin) {
      return true;
    }

    const hasCapability = requiredRoles.some((rawRole) => {
      const required = rawRole.toLowerCase();
      if (required === 'super_admin' || required === 'super-admin' || required === 'admin') {
        return Boolean(user.isSuperAdmin || user.isAdmin);
      }
      if (required === 'organiser' || required === 'organizer') {
        return Boolean(user.canOrganise || user.role.toLowerCase() === 'organiser');
      }
      if (required === 'attendee') {
        // Dual capability: approved Organisers retain full Attendee capabilities
        return user.canAttend !== false;
      }
      return user.role.toLowerCase() === required;
    });

    if (!hasCapability) {
      throw new ForbiddenException(
        `Insufficient permissions. Required: ${requiredRoles.join(', ')}`,
      );
    }

    return true;
  }
}
