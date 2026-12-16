import { execSync } from "child_process";

export const CONFIG = {
    initInfo: {
        SYSTEM_INFO: {
            hostname: execSync("hostname").toString().trim(),
            os: execSync('uname -r').toString().trim(),
            cpu: 'Intel® Core™ i9-13900H',
            case: 'Minisforum MS-01',
        },

        GAUGE_LIMITS: {
            temperature: {
                cpu: { min: 30, max: 90 },
                cx5: { min: 30, max: 105 },
            },
            io: {
                diskRead: { max: 5000 * 1024 * 1024 }, // PCIE 3.0 + PCIE 4.0 NVME SSD
                diskWrite: { max: 5000 * 1024 * 1024 },
                networkRx: { max: 500 * 1024 * 1024 }, // 4x1000 Network
                networkTx: { max: 250 * 1024 * 1024 },
                backupNetworkRx: { max: 7.5 * 1024 * 1024 }, // 60Mbps Network
                backupNetworkTx: { max: 2.5 * 1024 * 1024 }
            },
            fanSpeed: {
                cpu: { max: 4200 },
                ssd: { max: 4200 }
            }
        },
    },
    // lm_sensors json output, See `sensors -j`
    sensors: {
        cpu: {
            temperature: 'coretemp-isa-0000',
            tempField: 'Package id 0',
            tempInput: 'temp1_input'
        },
        fans: {
            systemSSD: {
                controller: 'nct6798-isa-0a20',
                id: 'fan1',
                input: 'fan1_input'
            },
            cpu: {
                controller: 'nct6798-isa-0a20',
                id: 'fan2',
                input: 'fan2_input'
            }
        }
    },
    network: {
        interface: 'ext1',
        backupInterface: 'enp0s20f0u4',
    },
    server: {
        port: 3000,
        corsOrigin: "*",
        corsMethods: ["GET", "POST"],
        trustedHost: 'monitor-ts.wtako.net'
    },
    commands: {
        sensors: {
            command: 'sensors -j'
        },
        cx5Temp: {
            command: 'sudo mstmget_temp -d 01:00.0'
        }
    },
    systemFiles: {
        stat: '/proc/stat',
        meminfo: '/proc/meminfo',
        diskstats: '/proc/diskstats',
        netdev: '/proc/net/dev',
        cpuinfo: '/proc/cpuinfo',
        // ib_rcv: '/sys/devices/pci0000:00/0000:00:02.1/0000:03:00.0/0000:04:00.0/0000:05:00.0/infiniband/mlx5_0/ports/1/counters/port_rcv_data',
        // ib_xmit: '/sys/devices/pci0000:00/0000:00:02.1/0000:03:00.0/0000:04:00.0/0000:05:00.0/infiniband/mlx5_0/ports/1/counters/port_xmit_data',
        uptime: '/proc/uptime',
        loadavg: '/proc/loadavg',

    },
    networkStatusAPI: 'http://100.64.0.102:8080/metrics' as string | null,
    iotLeases: '/var/lib/misc/dnsmasq.10.leases' as string | null,
    disks: {
        systemSSD: {
            label: 'systemSSD',
            name: 'System',
            device: '/dev/disk/by-id/nvme-Micron_7300_MTFDHBG3T8TDF_21012D5EF921',
            mountPoint: '/',
            tempLimit: { min: 30, max: 76 },
            sensor: {
                temperature: 'nvme-pci-5900',
                tempField: 'Composite',
                tempInput: 'temp1_input'
            }
        },
        storageSSD: {
            label: 'storageSSD',
            name: 'Storage',
            device: '/dev/disk/by-id/nvme-SAMSUNG_MZQL215THBLA-00AAZ_S6GTNE0T500485',
            mountPoint: '/mnt/storage',
            tempLimit: { min: 30, max: 84 },
            sensor: {
                temperature: 'nvme-pci-0200',
                tempField: 'Composite',
                tempInput: 'temp1_input'
            }
        }
    }
};

console.log(CONFIG.initInfo.SYSTEM_INFO)
