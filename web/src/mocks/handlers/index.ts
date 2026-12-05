import { http } from 'msw';
import { delay } from 'msw/utils/delay';
import { authHandlers } from './auth';

export const handlers = [
    http.all('/api/*', async () => {
        await delay();
    }),
    ...authHandlers,
];
