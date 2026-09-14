import { Injectable } from '@nestjs/common';

@Injectable()
export class DashboardService {
  async getAdminStats() {
    // TODO: Replace with real DB queries
    return {
      revenueToday: 1250000,
      revenueMonth: 35000000,
      totalEntriesExits: 1450,
      violationRate: 2.4, // %
      aiAccuracy: 98.5, // %
      revenueChart: [
        { day: 'T2', value: 1100000 },
        { day: 'T3', value: 1050000 },
        { day: 'T4', value: 1200000 },
        { day: 'T5', value: 1350000 },
        { day: 'T6', value: 1150000 },
        { day: 'T7', value: 950000 },
        { day: 'CN', value: 850000 },
      ],
      revenueSources: [
        { label: 'Gói tháng', value: 25000000, color: 'bg-brand' },
        { label: 'Lượt SV/GV', value: 7500000, color: 'bg-info' },
        { label: 'Khách vãng lai', value: 2500000, color: 'bg-warning' },
      ],
      lowReputationUsers: [
        { id: 1, name: 'Phạm Thị D', type: 'student', score: 35 },
        { id: 2, name: 'Nguyễn Văn A', type: 'student', score: 45 },
        { id: 3, name: 'Lê Văn C', type: 'lecturer', score: 50 },
        { id: 4, name: 'Trần Thị B', type: 'student', score: 60 },
        { id: 5, name: 'Hoàng Văn E', type: 'student', score: 65 },
      ]
    };
  }

  async getGuardStats() {
    // TODO: Replace with real DB queries
    return {
      quickStats: {
        vehiclesParked: 342,
        totalSlots: 500,
        slotsAvailable: 158,
        guestInLot: 12,
        pendingAlerts: 3,
      },
      hourlyChart: [
        { hour: '06:00', entry: 12, exit: 2 },
        { hour: '07:00', entry: 85, exit: 8 },
        { hour: '08:00', entry: 64, exit: 5 },
        { hour: '09:00', entry: 38, exit: 12 },
        { hour: '10:00', entry: 22, exit: 18 },
        { hour: '11:00', entry: 15, exit: 45 },
        { hour: '12:00', entry: 8, exit: 62 },
        { hour: '13:00', entry: 42, exit: 10 },
        { hour: '14:00', entry: 28, exit: 15 },
      ],
      recentCheckins: [
        { id: 1, plate: '59F1-12345', time: '14:32', type: 'student', status: 'success' },
        { id: 2, plate: '51H-98765', time: '14:28', type: 'lecturer', status: 'success' },
        { id: 3, plate: '59C1-55555', time: '14:15', type: 'guest', status: 'manual' },
        { id: 4, plate: '59F1-88888', time: '14:02', type: 'student', status: 'success' },
        { id: 5, plate: '51F-77777', time: '13:55', type: 'student', status: 'success' },
      ],
      recentAlerts: [
        { id: 1, slot: 'A-12', level: 'severe', time: '14:20', plate: '59F1-99999' },
        { id: 2, slot: 'B-05', level: 'medium', time: '13:45', plate: '51H-11111' },
        { id: 3, slot: 'C-18', level: 'light', time: '12:30', plate: '59C1-22222' },
      ]
    };
  }
}
