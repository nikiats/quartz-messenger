import type { components } from '../../lib/api/schema';

export type RegisterCredentials = components['schemas']['UserCreate'];
export type LoginCredentials = components['schemas']['SessionCreate'];
export type SessionCredentials = components['schemas']['SessionCredentials'];
export type AuthErrorResponse =
    | components['schemas']['Error400']
    | components['schemas']['Error401']
    | components['schemas']['Error409']
    | components['schemas']['Error500'];
