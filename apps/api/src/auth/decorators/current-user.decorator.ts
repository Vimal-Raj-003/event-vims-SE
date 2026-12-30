import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export interface CurrentUserData {
  sub: string;
  userId?: string;
  email: string;
  role: string;
  canAttend?: boolean;
  canOrganise?: boolean;
  isAdmin?: boolean;
  organiserId?: string;
  eventId?: string;
  attendeeId?: string;
  isSuperAdmin?: boolean;
  type: 'access' | 'refresh';
}

export const CurrentUser = createParamDecorator(
  (data: keyof CurrentUserData | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest<{ user: CurrentUserData }>();
    const user = request.user;

    if (!user) {
      return null;
    }

    return data ? user[data] : user;
  },
);
