import { http } from 'msw';
import { delay } from 'msw/utils/delay';
import { authHandlers } from './auth';
import { chatHandlers } from './chats';
import { websocketHandlers } from './ws';

export const handlers = [
    http.all('/api/*', async () => {
        await delay();
    }),
    ...authHandlers,
    ...chatHandlers,
    ...websocketHandlers,
];
