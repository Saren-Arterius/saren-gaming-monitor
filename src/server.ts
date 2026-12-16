import path from 'path';
import { CONFIG } from './config';
import { SystemMonitor } from './systemMonitor';
import { IOTMonitor } from './iotMonitor';
import { InternetMonitor } from './internetMonitor';
import { LanMonitor, RateHostResult, TransformedRealTimeRate } from './lanMonitor';

type SseClient = { trusted: boolean; send: (event: string, data: unknown) => void };

export class AppServer {
    private clients = new Set<SseClient>();
    private systemMonitor = new SystemMonitor();
    private iotMonitor = new IOTMonitor();
    private internetMonitor = new InternetMonitor();
    private lanMonitor = new LanMonitor();

    constructor() {
        this.setupMonitoring();
    }

    private broadcast(event: string, data: unknown, filter?: (c: SseClient) => boolean) {
        for (const c of this.clients) if (!filter || filter(c)) c.send(event, data);
    }

    private async handleRequest(req: Request) {
        const url = new URL(req.url);
        const pathname = url.pathname;
        const isLite = url.searchParams.has('lite');

        // API Routes
        if (pathname === '/network-total') {
            try {
                const metrics = this.systemMonitor.getMetrics();
                return Response.json({
                    networkRxTotal: metrics?.io.networkRxTotal,
                    networkTxTotal: metrics?.io.networkTxTotal,
                    uptime: metrics?.uptime
                });
            } catch (error) {
                return Response.json({ error: 'Failed to fetch system metrics' }, { status: 500 });
            }
        }

        if (pathname === '/current') {
            try {
                const metrics = this.systemMonitor.getMetrics();
                const storageInfo = this.systemMonitor.getStorageInfo();
                const host = req.headers.get('host');
                const includeIPHistory = host === CONFIG.server.trustedHost;
                let networkMetrics = this.systemMonitor.getNetworkMetricsPartial(includeIPHistory);
                const lanInfo = this.lanMonitor.getCachedData();

                if (isLite && networkMetrics) {
                    // Create a shallow copy to prevent modifying the cached reference if applicable
                    networkMetrics = { ...networkMetrics };
                    if (networkMetrics.ping_statistics) {
                        const { minute_history, ...pingRest } = networkMetrics.ping_statistics;
                        networkMetrics.ping_statistics = pingRest as any;
                    }
                    if (networkMetrics.network_traffic) {
                        const { minute_history, ...trafficRest } = networkMetrics.network_traffic;
                        networkMetrics.network_traffic = trafficRest as any;
                    }
                }
                return Response.json({
                    info: CONFIG.initInfo,
                    metrics,
                    networkMetrics,
                    storageInfo,
                    lanInfo,
                    ...(!isLite && {
                        iotMetrics: this.iotMonitor.getCachedData(),
                        internetMetrics: this.internetMonitor.getCachedData()
                    })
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
        const trusted = req.headers.get('host') === CONFIG.server.trustedHost;
        const enc = new TextEncoder();
        let client: SseClient;
        const drop = () => this.clients.delete(client);
        const stream = new ReadableStream({
            start: (ctrl) => {
                client = {
                    trusted,
                    send: (event, data) => {
                        try {
                            ctrl.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data) ?? 'null'}\n\n`));
                        } catch {
                            drop();
                        }
                    }
                };
                this.clients.add(client);
                client.send('initInfo', CONFIG.initInfo);
                client.send('metrics', this.systemMonitor.getMetrics());
                client.send('lanInfo', { lanInfo: this.lanMonitor.getCachedData() });
                client.send('storageInfo', { storageInfo: this.systemMonitor.getStorageInfo() });
                client.send('networkMetrics', {
                    networkMetrics: this.systemMonitor.getNetworkMetricsPartial(trusted),
                    iotMetrics: this.iotMonitor.getCachedData(),
                    internetMetrics: this.internetMonitor.getCachedData()
                });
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
        this.iotMonitor.start().catch(e => console.error("Failed to start IOTMonitor", e));
        this.internetMonitor.start().catch(e => console.error("Failed to start InternetMonitor", e));
        this.lanMonitor.start((lanInfo: TransformedRealTimeRate) => {
            this.broadcast('lanInfo', { lanInfo });
        });
        (async () => {
            const metrics = await this.systemMonitor.updateMetrics();
            const networkMetrics = await this.systemMonitor.updateNetworkMetrics();
            const storageInfo = await this.systemMonitor.updateStorageInfo();
            console.log(metrics);
            console.log(networkMetrics);
            console.log(JSON.stringify(storageInfo, null, 2));
            while (true) {
                try {
                    await this.systemMonitor.updateNetworkMetrics();

                    const iotMetrics = this.iotMonitor.getCachedData();
                    const internetMetrics = this.internetMonitor.getCachedData();

                    this.broadcast('networkMetrics', {
                        networkMetrics: this.systemMonitor.getNetworkMetricsPartial(true),
                        iotMetrics,
                        internetMetrics
                    }, c => c.trusted);

                    this.broadcast('networkMetrics', {
                        networkMetrics: this.systemMonitor.getNetworkMetricsPartial(false),
                        iotMetrics,
                        internetMetrics
                    }, c => !c.trusted);
                } catch (e) {
                    console.error(e);
                }
                await new Promise(resolve => setTimeout(resolve, 2500));
            }
        })();

        setInterval(async () => {
            const metrics = await this.systemMonitor.updateMetrics();
            this.broadcast('metrics', metrics);
        }, 1000);

        setInterval(async () => {
            const storageInfo = await this.systemMonitor.updateStorageInfo();
            console.log(storageInfo);
            this.broadcast('storageInfo', { storageInfo });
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
