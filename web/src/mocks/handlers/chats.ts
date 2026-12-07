import { http, HttpResponse } from 'msw';
import { MOCK_CHATS } from '../static';

export const chatHandlers = [
	http.get('/api/chats', () => {
		return HttpResponse.json(MOCK_CHATS);
	}),
];
