import path from 'path';
import { CONFIG } from './config';
import { SystemMonitor } from './systemMonitor';
import { VLLMMonitor } from './vllmMonitor';
import { AIGlobalHealth } from './aiHealth';

type SseClient = (event: string, data: unknown) => void;

export class AppServer {
    private clients = new Set<SseClient>();
    private systemMonitor = new SystemMonitor();
    private vllmMonitor = new VLLMMonitor();
    private aiHealth = new AIGlobalHealth();

    constructor() {
        this.setupMonitoring();
    }

    private broadcast(event: string, data: unknown) {
        for (const send of this.clients) send(event, data);
    }

    private async handleRequest(req: Request) {
        const url = new URL(req.url);
        const pathname = url.pathname;

        // API Routes

        if (pathname === '/current') {
            try {
                const metrics = this.systemMonitor.getMetrics();
                const storageInfo = this.systemMonitor.getStorageInfo();
                const aiHealth = this.aiHealth.getHealth();
                return Response.json({
                    info: CONFIG.initInfo,
                    metrics,
                    storageInfo,
                    aiHealth
                });
            } catch (error) {
                return Response.json({ error: 'Failed to fetch system metrics' }, { status: 500 });
            }
        }

        // Static Files
        let filePath = path.join(__dirname, 'public', pathname === '/' ? 'index.html' : pathname);
        const file = Bun.file(filePath);
        if (await file.exists()) {
            return new Response(file);
        } else {
            return new Response('Not Found', { status: 404 });
        }
    }

    private handleEvents(req: Request) {
        const enc = new TextEncoder();
        let send: SseClient;
        const drop = () => this.clients.delete(send);
        const stream = new ReadableStream({
            start: (ctrl) => {
                send = (event, data) => {
                    try {
                        ctrl.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data) ?? 'null'}\n\n`));
                    } catch {
                        drop();
                    }
                };
                this.clients.add(send);
                send('initInfo', CONFIG.initInfo);
                send('metrics', this.systemMonitor.getMetrics());
                send('storageInfo', { storageInfo: this.systemMonitor.getStorageInfo() });
                send('vllmMetrics', this.vllmMonitor.getMetrics());
                send('aiHealth', { aiHealth: this.aiHealth.getHealth() });
            },
            cancel: drop
        });
        req.signal.addEventListener('abort', drop);
        return new Response(stream, {
            headers: {
                'Content-Type': 'text/event-stream',
                'Cache-Control': 'no-cache',
                'X-Accel-Buffering': 'no',
                'Access-Control-Allow-Origin': CONFIG.server.corsOrigin
            }
        });
    }

    private setupMonitoring() {
        (async () => {
            const metrics = await this.systemMonitor.updateMetrics();
            const storageInfo = await this.systemMonitor.updateStorageInfo();
            const vllmMetrics = await this.vllmMonitor.updateMetrics();
            const aiHealth = await this.aiHealth.updateHealth();
            console.log(metrics);
            console.log(JSON.stringify(storageInfo, null, 2));
            console.log(vllmMetrics);
            console.log(aiHealth);
        })();

        setInterval(async () => {
            const metrics = await this.systemMonitor.updateMetrics();
            // console.log(metrics);
            this.broadcast('metrics', metrics);
        }, 1000);
        setInterval(async () => {
            const storageInfo = await this.systemMonitor.updateStorageInfo();
            console.log(storageInfo);
            this.broadcast('storageInfo', { storageInfo });
        }, 5000);
        setInterval(async () => {
            const vllmMetrics = await this.vllmMonitor.updateMetrics();
            this.broadcast('vllmMetrics', { vllmMetrics });
        }, 1000);
        setInterval(async () => {
            await this.aiHealth.updateHealth();
            this.broadcast('aiHealth', { aiHealth: this.aiHealth.getHealth() });
        }, 5000);
    }

    start() {
        Bun.serve({
            port: CONFIG.server.port,
            fetch: async (req, server) => {
                if (new URL(req.url).pathname === '/events') {
                    server.timeout(req, 0); // SSE stays open; don't let Bun's idle timeout close it
                    return this.handleEvents(req);
                }
                return this.handleRequest(req);
            }
        });
        console.log(`Server running on http://localhost:${CONFIG.server.port}`);
    }
}
