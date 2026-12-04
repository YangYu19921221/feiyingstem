/**
 * 排名变化通知组件 - 超越/被超越提示
 *
 * 2026-12 换成「折纸课桌」的样子(eh-cp-note-,样式在 styles/pages/competition.css,只有单词竞赛页用它)。
 */
import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { competitionWS } from '../services/websocket';

interface Notification {
  id: string;
  type: 'overtake' | 'overtaken' | 'combo';
  message: string;
  data: {
    overtaker_name?: string;
    overtaken_name?: string;
    new_rank: number;
  };
}

// 服务端推来的消息 data 可能缺(类型上就是可选的),缺了这条不弹
interface NotificationMessage {
  data?: Notification['data'] & { message: string };
}

const RankNotification: React.FC = () => {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const timers: number[] = [];
    const addNotification = (notification: Notification) => {
      setNotifications((current) => [...current.slice(-2), notification]);
      timers.push(window.setTimeout(() => {
        setNotifications((current) => current.filter((item) => item.id !== notification.id));
      }, 3000));
    };

    // 监听超越通知
    const handleOvertake = (message: NotificationMessage) => {
      if (!message.data) return;
      const notification: Notification = {
        id: `overtake-${Date.now()}`,
        type: 'overtake',
        message: message.data.message,
        data: message.data
      };

      addNotification(notification);
    };

    // 监听被超越通知
    const handleOvertaken = (message: NotificationMessage) => {
      if (!message.data) return;
      const notification: Notification = {
        id: `overtaken-${Date.now()}`,
        type: 'overtaken',
        message: message.data.message,
        data: message.data
      };

      addNotification(notification);
    };

    // 监听连击里程碑
    const handleComboMilestone = (message: NotificationMessage) => {
      if (!message.data) return;
      const notification: Notification = {
        id: `combo-${Date.now()}`,
        type: 'combo',
        message: message.data.message,
        data: { new_rank: 0 }
      };

      addNotification(notification);
    };

    competitionWS.on('overtake', handleOvertake);
    competitionWS.on('overtaken', handleOvertaken);
    competitionWS.on('combo_milestone', handleComboMilestone);

    return () => {
      competitionWS.off('overtake', handleOvertake);
      competitionWS.off('overtaken', handleOvertaken);
      competitionWS.off('combo_milestone', handleComboMilestone);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  return (
    <div className="eh-cp-notes" aria-live="polite" aria-atomic="false">
      <AnimatePresence>
        {notifications.map((notification) => (
          <motion.div
            key={notification.id}
            initial={reduceMotion ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: reduceMotion ? 0 : 0.26, ease: [0.16, 1, 0.3, 1] }}
            className={`eh-cp-note eh-cp-note-${notification.type}`}
          >
            <span className="eh-cp-note-ico" aria-hidden="true">
              {notification.type === 'overtake' ? '⬆️' : notification.type === 'combo' ? '🔥' : '🔄'}
            </span>
            <div className="eh-grow" style={{ minWidth: 0 }}>
              <div className="eh-cp-note-t">
                {notification.type === 'overtake' ? '排名上升' : notification.type === 'combo' ? '连击达成' : '排名有变化'}
              </div>
              <div className="eh-cp-note-m eh-trunc">{notification.message}</div>
            </div>
            {/* 排名徽章 */}
            {notification.data.new_rank > 0 && (
              <span className="eh-cp-note-rk eh-num">第 {notification.data.new_rank}</span>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};

export default RankNotification;
