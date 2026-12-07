import { http } from 'msw';
import { delay } from 'msw/utils/delay';
import { authHandlers } from './auth';
import { chatHandlers } from './chats';

export const handlers = [
    http.all('/api/*', async () => {
        await delay();
    }),
    ...authHandlers,
    ...chatHandlers,
];
