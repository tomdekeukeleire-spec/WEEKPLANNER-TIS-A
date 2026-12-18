import { useState, useEffect, useRef } from 'react';
import { UserSession, Task, Priority, TeamMember } from './types';
import {
  PermanentieRotation,
  PermanentieOverride,
  PermanentieConflict,
  getPermanentieForDate,
  getPermanentieConflictForDate,
  getCurrentWeekWeekdays
} from './permanentie';
import LoginScreen from './components/LoginScreen';
import TeamPlanner, { WorkFromHomeEntry } from './components/TeamPlanner';
import WeekOverview from './components/WeekOverview';
import PlannerCanvas from './components/PlannerCanvas';
import ArchiveScreen from './components/ArchiveScreen';
import TeamSettingsScreen from './components/TeamSettingsScreen';
import NieuweTaakModal from './components/NieuweTaakModal';
import TvhLogo from './components/TvhLogo';
import { teamMembers as initialTeamMembers } from './constants';
import { supabase } from './supabase';
import {
  LogOut,
  CalendarDays,
  CalendarRange,
  Archive,
  Settings,
  AlertTriangle,
  Shield,
  X
} from 'lucide-react';

function formatIsoDateLocal(d: Date): string {
  const yyyy = String(d.getFullYear());
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return [yyyy, mm, dd].join('-');
}

function parseTimeToDecimal(timeStr: string | null | undefined): number {
  if (!timeStr || typeof timeStr !== 'string' || !timeStr.includes(':')) {
    return 0;
  }
  const parts = timeStr.split(':');
  const hours = Number(parts[0]) || 0;
  const minutes = Number(parts[1]) || 0;
  return hours + minutes / 60;
}

function getISOWeekFromDate(d: Date): number {
  if (!d || isNaN(d.getTime())) return 22;
  const dateCopy = new Date(d.getTime());
  dateCopy.setHours(0, 0, 0, 0);
  dateCopy.setDate(dateCopy.getDate() + 3 - ((dateCopy.getDay() + 6) % 7));
  const week1 = new Date(dateCopy.getFullYear(), 0, 4);
  return 1 + Math.round(((dateCopy.getTime() - week1.getTime()) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7);
}

function dbToTask(row: any): Task {
  return {
    id: String(row.id),
    date: row.date,
    week: Number(row.week),
    teamMemberId: String(row.assigned_to),
    subject: row.subject || undefined,
    description: row.description,
    startTime: row.start_time,
    endTime: row.end_time,
    priority: row.priority as Priority,
    createdBy: row.created_by || 'User',
    createdAt: Number(row.created_at),
    status: row.status || 'active'
  };
}

function dbToWfh(row: any): WorkFromHomeEntry {
  return {
    id: String(row.id),
    teamMemberId: String(row.team_member_id),
    workDate: String(row.work_date),
    startTime: row.start_time || '08:00',
    endTime: row.end_time || '17:00'
  };
}

function dbToRotation(row: any): PermanentieRotation {
  return {
    id: String(row.id),
    effectiveFrom: String(row.effective_from),
    memberIds: Array.isArray(row.member_ids) ? row.member_ids.map(String) : [],
    anchorMemberId: String(row.anchor_member_id),
    note: row.note || undefined
  };
}

function dbToOverride(row: any): PermanentieOverride {
  return {
    workDate: String(row.work_date),
    originalMemberId: String(row.original_member_id),
    assignedMemberId: String(row.assigned_member_id),
    note: row.note || undefined,
    updatedBy: row.updated_by || undefined
  };
}

function taskToDb(task: Partial<Task>): any {
  const row: any = {};
  if (task.id !== undefined) row.id = task.id;
  if (task.date !== undefined) row.date = task.date;
  if (task.week !== undefined) row.week = Number(task.week);
  if (task.teamMemberId !== undefined) row.assigned_to = task.teamMemberId;
  if (task.subject !== undefined) row.subject = task.subject || null;
  if (task.description !== undefined) row.description = task.description;
  if (task.startTime !== undefined) row.start_time = task.startTime;
  if (task.endTime !== undefined) row.end_time = task.endTime;
  if (task.priority !== undefined) row.priority = task.priority;
  if (task.createdBy !== undefined) row.created_by = task.createdBy;
  if (task.createdAt !== undefined) row.created_at = task.createdAt;
  if (task.status !== undefined) row.status = task.status;
  return row;
}

export default function App() {
  const [session, setSession] = useState<UserSession | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [wfhEntries, setWfhEntries] = useState<WorkFromHomeEntry[]>([]);
  const [rotations, setRotations] = useState<PermanentieRotation[]>([]);
  const [overrides, setOverrides] = useState<PermanentieOverride[]>([]);
  const [teamMembersState, setTeamMembersState] = useState<TeamMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [activeTab, setActiveTab] = useState<'dag' | 'week' | 'analytics' | 'archive' | 'settings'>('dag');

  const [selectedDate, setSelectedDate] = useState(() => formatIsoDateLocal(new Date()));

  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [defaultTaskMemberId, setDefaultTaskMemberId] = useState('');
  const [defaultTaskTime, setDefaultTaskTime] = useState('08:00');
  const [notification, setNotification] = useState<string | null>(null);
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);
  const notificationTimeoutRef = useRef<number | null>(null);

  const [permModalDate, setPermModalDate] = useState<string | null>(null);
  const [permSelectedMemberId, setPermSelectedMemberId] = useState('');
  const [permNote, setPermNote] = useState('');
  const [savingPerm, setSavingPerm] = useState(false);

  const [dismissedConflictKeys, setDismissedConflictKeys] = useState<string[]>([]);

  const triggerNotification = (msg: string) => {
    if (notificationTimeoutRef.current) window.clearTimeout(notificationTimeoutRef.current);
    setNotification(msg);
    notificationTimeoutRef.current = window.setTimeout(() => setNotification(null), 4000);
  };

  const fetchTeamMembers = async () => {
    try {
      const { data, error } = await supabase
        .from('team_members')
        .select('*')
        .order('created_at', { ascending: true });

      if (error || !data || data.length === 0) {
        setTeamMembersState(initialTeamMembers);
      } else {
        setTeamMembersState(data);
      }
    } catch {
      setTeamMembersState(initialTeamMembers);
    } finally {
      setLoadingMembers(false);
    }
  };

  const fetchRotations = async () => {
    const { data, error } = await supabase
      .from('permanentie_rotations')
      .select('*')
      .order('effective_from', { ascending: true });
    if (!error && data) setRotations(data.map(dbToRotation));
  };

  const fetchOverrides = async () => {
    const { data, error } = await supabase.from('permanentie_overrides').select('*');
    if (!error && data) setOverrides(data.map(dbToOverride));
  };

  useEffect(() => {
    fetchTeamMembers();
  }, []);

  useEffect(() => {
    if (loadingMembers) return;

    const syncUserSession = (sbSession: any) => {
      if (!sbSession?.user) {
        setSession(null);
        return;
      }

      const user = sbSession.user;
      const email = user.email || '';
      const fullName = user.user_metadata?.full_name || user.user_metadata?.name || 'Teamlid';

      const matched = teamMembersState.find((m) => {
        const dbEmail = (m as any).email;
        if (!dbEmail || typeof dbEmail !== 'string') return false;
        return dbEmail.trim().toLowerCase() === email.trim().toLowerCase();
      });

      const isTom =
        email.toLowerCase().includes('tom.de.keukeleire') ||
        fullName.toLowerCase().includes('tom de keukeleire');
      const isBart =
        email.toLowerCase().includes('bart.vanneste') ||
        fullName.toLowerCase().includes('bart vanneste');

      if (isTom) {
        setSession({
          memberId: matched?.id || '6',
          name: 'Tom De Keukeleire',
          initials: matched?.initials || 'FIF',
          role: 'Superuser'
        });
        setAuthError(null);
        return;
      }
      if (isBart) {
        setSession({
          memberId: matched?.id || '16',
          name: 'Bart Vanneste',
          initials: matched?.initials || 'BT',
          role: 'Superuser'
        });
        setAuthError(null);
        return;
      }

      if (matched) {
        setSession({ memberId: matched.id, name: matched.name, initials: matched.initials, role: 'User' });
        setAuthError(null);
      } else {
        supabase.auth.signOut();
        setSession(null);
        setAuthError(
          'Toegang geweigerd. Uw TVH-account (' +
            email +
            ') is niet geautoriseerd voor deze weekplanner. Neem contact op met Tom of Bart.'
        );
      }
    };

    supabase.auth.getSession().then(({ data: { session: s } }) => syncUserSession(s));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => syncUserSession(s));

    return () => subscription.unsubscribe();
  }, [teamMembersState, loadingMembers]);

  useEffect(() => {
    if (!session) return;

    const fetchTasks = async () => {
      const { data } = await supabase.from('tasks').select('*').order('created_at', { ascending: true });
      if (data) setTasks(data.map(dbToTask));
    };

    const fetchWfh = async () => {
      const { data, error } = await supabase.from('work_from_home').select('*');
      if (!error && data) setWfhEntries(data.map(dbToWfh));
    };

    fetchTasks();
    fetchWfh();
    fetchRotations();
    fetchOverrides();

    const tasksChannel = supabase
      .channel('public:tasks-all')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, (payload) => {
        if (payload.eventType === 'INSERT') {
          const mapped = dbToTask(payload.new);
          setTasks((prev) => (prev.some((t) => t.id === mapped.id) ? prev : [...prev, mapped]));
        } else if (payload.eventType === 'UPDATE') {
          const mapped = dbToTask(payload.new);
          setTasks((prev) => prev.map((t) => (t.id === mapped.id ? mapped : t)));
        } else if (payload.eventType === 'DELETE') {
          setTasks((prev) => prev.filter((t) => t.id !== payload.old.id));
        }
      })
      .subscribe();

    const wfhChannel = supabase
      .channel('public:work-from-home-all')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'work_from_home' }, (payload) => {
        if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
          const mapped = dbToWfh(payload.new);
          setWfhEntries((prev) => {
            const exists = prev.some(
              (w) => w.id === mapped.id || (w.teamMemberId === mapped.teamMemberId && w.workDate === mapped.workDate)
            );
            if (exists) {
              return prev.map((w) =>
                w.id === mapped.id || (w.teamMemberId === mapped.teamMemberId && w.workDate === mapped.workDate)
                  ? mapped
                  : w
              );
            }
            return [...prev, mapped];
          });
        } else if (payload.eventType === 'DELETE') {
          setWfhEntries((prev) => prev.filter((w) => w.id !== String(payload.old.id)));
        }
      })
      .subscribe();

    const permOverridesChannel = supabase
      .channel('public:perm-overrides-all')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'permanentie_overrides' }, () => {
        fetchOverrides();
      })
      .subscribe();

    const permRotationsChannel = supabase
      .channel('public:perm-rotations-all')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'permanentie_rotations' }, () => {
        fetchRotations();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(tasksChannel);
      supabase.removeChannel(wfhChannel);
      supabase.removeChannel(permOverridesChannel);
      supabase.removeChannel(permRotationsChannel);
    };
  }, [session]);

  const handleOpenPermanentieModal = (dateStr: string) => {
    const current = getPermanentieForDate(dateStr, rotations, overrides);
    if (!current) return;
    setPermModalDate(dateStr);
    setPermSelectedMemberId(current.assignedMemberId);
    setPermNote(current.note || '');
  };

  const handlePermMemberSelectChange = (newMemberId: string) => {
    setPermSelectedMemberId(newMemberId);
    if (!permModalDate) return;
    const current = getPermanentieForDate(permModalDate, rotations, overrides);
    if (!current) return;
    const origMember = teamMembersState.find((m) => String(m.id) === String(current.originalMemberId));
    if (String(newMemberId) !== String(current.originalMemberId)) {
      setPermNote('Permanentie overgenomen van ' + (origMember?.name || 'collega'));
    } else {
      setPermNote('');
    }
  };

  const handleSavePermanentieOverride = async () => {
    if (!permModalDate) return;
    const current = getPermanentieForDate(permModalDate, rotations, overrides);
    if (!current) return;

    setSavingPerm(true);
    try {
      if (String(permSelectedMemberId) === String(current.originalMemberId) && !permNote.trim()) {
        const { error } = await supabase.from('permanentie_overrides').delete().eq('work_date', permModalDate);
        if (error) triggerNotification('Fout bij herstellen permanentie: ' + error.message);
      } else {
        const origMember = teamMembersState.find((m) => String(m.id) === String(current.originalMemberId));
        const finalNote =
          permNote.trim() ||
          (String(permSelectedMemberId) !== String(current.originalMemberId)
            ? 'Permanentie overgenomen van ' + (origMember?.name || 'collega')
            : null);

        const { error } = await supabase
          .from('permanentie_overrides')
          .upsert(
            {
              work_date: permModalDate,
              original_member_id: current.originalMemberId,
              assigned_member_id: permSelectedMemberId,
              note: finalNote,
              updated_by: session?.name || 'User',
              updated_at: new Date().toISOString()
            },
            { onConflict: 'work_date' }
          );
        if (error) triggerNotification('Fout bij opslaan overname: ' + error.message);
      }

      await fetchOverrides();
      setPermModalDate(null);
      triggerNotification('Permanentie voor ' + permModalDate + ' bijgewerkt.');
    } finally {
      setSavingPerm(false);
    }
  };

  const handleConfirmLogout = async () => {
    setConfirmLogoutOpen(false);
    await supabase.auth.signOut();
    setSession(null);
    setTasks([]);
    setWfhEntries([]);
  };

  const handleAddTaskTrigger = (memberId: string, initialHour?: string, specificDate?: string) => {
    setEditingTask(null);
    const targetId = memberId || (session?.role === 'Superuser' ? teamMembersState[0]?.id : session?.memberId) || '';

    if (specificDate) {
      setSelectedDate(specificDate);
    }

    setDefaultTaskMemberId(targetId);
    setDefaultTaskTime(initialHour || '08:00');
    setIsModalOpen(true);
  };

  const handleEditTaskTrigger = (task: Task) => {
    setEditingTask(task);
    setIsModalOpen(true);
  };

  const handleSaveTask = async (taskPayload: any) => {
    setIsModalOpen(false);

    const initialDate = taskPayload.date || selectedDate;
    const endDate = taskPayload.endDate || initialDate;
    const isLeaveOrSickness =
      taskPayload.subject === 'Afwezig' ||
      taskPayload.subject === 'Verlof' ||
      taskPayload.subject === 'Ziekte';

    if (isLeaveOrSickness && !taskPayload.id) {
      const conflicts = tasks.filter((t) => {
        if (
          t.teamMemberId !== taskPayload.teamMemberId ||
          t.status !== 'active' ||
          t.date < initialDate ||
          t.date > endDate
        ) {
          return false;
        }
        const tStart = parseTimeToDecimal(t.startTime);
        const tEnd = parseTimeToDecimal(t.endTime);
        const pStart = parseTimeToDecimal(taskPayload.startTime);
        const pEnd = parseTimeToDecimal(taskPayload.endTime);
        return tStart < pEnd && tEnd > pStart;
      });

      if (conflicts.length > 0) {
        const conflictIds = conflicts.map((c) => c.id);
        setTasks((prev) => prev.map((t) => (conflictIds.includes(t.id) ? { ...t, status: 'cancelled' as any } : t)));
        const { error } = await supabase.from('tasks').update({ status: 'cancelled' }).in('id', conflictIds);
        if (error) triggerNotification('Database fout (Annuleren): ' + error.message);
      }
    }

    if (taskPayload.conflictResolution && taskPayload.conflictTaskId) {
      const confId = taskPayload.conflictTaskId;
      const targetOldTask = tasks.find((t) => t.id === confId);

      if (targetOldTask) {
        if (taskPayload.conflictResolution === 'overwrite') {
          setTasks((prev) => prev.filter((t) => t.id !== confId));
          const { error } = await supabase.from('tasks').delete().eq('id', confId);
          if (error) triggerNotification('Database fout (Overschrijven): ' + error.message);
        } else if (taskPayload.conflictResolution === 'split') {
          const oldStart = targetOldTask.startTime;
          const oldEnd = targetOldTask.endTime;
          const newStart = taskPayload.startTime;
          const newEnd = taskPayload.endTime;

          if (oldStart < newStart) {
            const { error } = await supabase.from('tasks').update({ end_time: newStart }).eq('id', confId);
            if (error) triggerNotification('Database fout (Splitsen begin): ' + error.message);
          } else {
            const { error } = await supabase.from('tasks').delete().eq('id', confId);
            if (error) triggerNotification('Database fout (Verwijderen deel): ' + error.message);
          }

          if (oldEnd > newEnd) {
            const remainderId = Math.random().toString(36).substring(2, 9);
            const remainderTask: Task = {
              ...targetOldTask,
              id: remainderId,
              startTime: newEnd,
              endTime: oldEnd,
              createdAt: Date.now()
            };
            const { error } = await supabase.from('tasks').insert(taskToDb(remainderTask));
            if (error) triggerNotification('Database fout (Splitsen staart): ' + error.message);
          }
        }
      }
    }

    if (taskPayload.id) {
      const index = tasks.findIndex((t) => t.id === taskPayload.id);
      if (index === -1) return;
      const original = tasks[index];
      const updatedTask = { ...original, ...taskPayload } as Task;
      setTasks((prev) => {
        const copy = [...prev];
        copy[index] = updatedTask;
        return copy;
      });

      const { error } = await supabase.from('tasks').update(taskToDb(updatedTask)).eq('id', updatedTask.id);
      if (error) {
        triggerNotification('Fout bij updaten in database: ' + error.message);
        setTasks((prev) => {
          const copy = [...prev];
          copy[index] = original;
          return copy;
        });
      }
    } else if (endDate && endDate !== initialDate) {
      const generatedTasks: Task[] = [];
      const dbRows: any[] = [];
      const [sY, sM, sD] = initialDate.split('-').map(Number);
      const [eY, eM, eD] = endDate.split('-').map(Number);
      const current = new Date(sY, sM - 1, sD);
      const end = new Date(eY, eM - 1, eD);

      while (current <= end) {
        const dayOfWeek = current.getDay();
        if (dayOfWeek !== 0 && dayOfWeek !== 6) {
          const newTask: Task = {
            id: Math.random().toString(36).substring(2, 9),
            date: formatIsoDateLocal(current),
            week: getISOWeekFromDate(current),
            teamMemberId: taskPayload.teamMemberId!,
            subject: taskPayload.subject,
            description: taskPayload.description!,
            startTime: taskPayload.startTime!,
            endTime: taskPayload.endTime!,
            priority: taskPayload.priority!,
            createdBy: session?.name || 'User',
            createdAt: Date.now(),
            status: 'active'
          };
          generatedTasks.push(newTask);
          dbRows.push(taskToDb(newTask));
        }
        current.setDate(current.getDate() + 1);
      }

      if (generatedTasks.length === 0) {
        triggerNotification('De geselecteerde periode bevat geen werkdagen.');
        return;
      }

      setTasks((prev) => [...prev, ...generatedTasks]);
      const { error } = await supabase.from('tasks').insert(dbRows);
      if (error) {
        triggerNotification('Database fout (Periode): ' + error.message);
        const addedIds = generatedTasks.map((t) => t.id);
        setTasks((prev) => prev.filter((t) => !addedIds.includes(t.id)));
      } else {
        triggerNotification('Periode ingepland voor ' + generatedTasks.length + ' werkdagen.');
      }
    } else if (taskPayload.repeatWeekly) {
      const targetYear = new Date(initialDate).getFullYear();
      const generatedTasks: Task[] = [];
      const dbRows: any[] = [];
      const currentNewDate = new Date(initialDate);

      while (currentNewDate.getFullYear() === targetYear) {
        const newTask: Task = {
          id: Math.random().toString(36).substring(2, 9),
          date: formatIsoDateLocal(currentNewDate),
          week: getISOWeekFromDate(currentNewDate),
          teamMemberId: taskPayload.teamMemberId!,
          subject: taskPayload.subject,
          description: taskPayload.description!,
          startTime: taskPayload.startTime!,
          endTime: taskPayload.endTime!,
          priority: taskPayload.priority!,
          createdBy: session?.name || 'User',
          createdAt: Date.now(),
          status: 'active'
        };
        generatedTasks.push(newTask);
        dbRows.push(taskToDb(newTask));
        currentNewDate.setDate(currentNewDate.getDate() + 7);
      }

      setTasks((prev) => [...prev, ...generatedTasks]);
      const { error } = await supabase.from('tasks').insert(dbRows);
      if (error) {
        triggerNotification('Database fout (Wekelijks): ' + error.message);
        const addedIds = generatedTasks.map((t) => t.id);
        setTasks((prev) => prev.filter((t) => !addedIds.includes(t.id)));
      } else {
        triggerNotification('Wederkerend item ingepland voor ' + generatedTasks.length + ' weken.');
      }
    } else {
      const newId = Math.random().toString(36).substring(2, 9);
      const newTask: Task = {
        id: newId,
        date: initialDate,
        week: taskPayload.week || 22,
        teamMemberId: taskPayload.teamMemberId!,
        subject: taskPayload.subject,
        description: taskPayload.description!,
        startTime: taskPayload.startTime!,
        endTime: taskPayload.endTime!,
        priority: taskPayload.priority!,
        createdBy: session?.name || 'User',
        createdAt: Date.now(),
        status: 'active'
      };
      setTasks((prev) => [...prev, newTask]);

      const { error } = await supabase.from('tasks').insert([taskToDb(newTask)]);
      if (error) {
        triggerNotification('Database weigert deze taak: ' + error.message);
        setTasks((prev) => prev.filter((t) => t.id !== newId));
      }
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    setIsModalOpen(false);
    const targetTask = tasks.find((t) => t.id === taskId);
    const original = [...tasks];

    setTasks((prev) => prev.filter((t) => t.id !== taskId));

    const { error } = await supabase.from('tasks').delete().eq('id', taskId);

    if (error) {
      triggerNotification('Fout bij verwijderen: ' + error.message);
      setTasks(original);
    } else if (
      targetTask &&
      (targetTask.subject === 'Afwezig' ||
        targetTask.subject === 'Verlof' ||
        targetTask.subject === 'Ziekte')
    ) {
      const hiddenConflicts = original.filter(
        (t) => t.teamMemberId === targetTask.teamMemberId && t.date === targetTask.date && t.status === 'cancelled'
      );
      if (hiddenConflicts.length > 0) {
        const hiddenIds = hiddenConflicts.map((h) => h.id);
        setTasks((prev) => prev.map((t) => (hiddenIds.includes(t.id) ? { ...t, status: 'active' as any } : t)));
        await supabase.from('tasks').update({ status: 'active' }).in('id', hiddenIds);
        triggerNotification('Onderliggende taken automatisch heractiveerd.');
      }
    }
  };

  if (loadingMembers) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl px-6 py-5 shadow-sm text-sm font-semibold text-slate-700">
          Teamgegevens laden...
        </div>
      </div>
    );
  }

  if (authError) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-red-200 rounded-2xl max-w-md w-full p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2.5 text-[#E30613] font-bold text-sm">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>Geen toegang</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">{authError}</p>
          <button
            type="button"
            onClick={() => setAuthError(null)}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-950 text-white cursor-pointer"
          >
            Opnieuw proberen
          </button>
        </div>
      </div>
    );
  }

  if (!session) {
    return <LoginScreen />;
  }

  const selectedDayPermanentie = getPermanentieForDate(selectedDate, rotations, overrides);
  const selectedDayConflict = getPermanentieConflictForDate(
    selectedDate,
    rotations,
    overrides,
    tasks,
    teamMembersState
  );

  const currentWeekDays = getCurrentWeekWeekdays();
  const currentWeekConflicts: PermanentieConflict[] = currentWeekDays
    .map((d) => getPermanentieConflictForDate(d, rotations, overrides, tasks, teamMembersState))
    .filter((c): c is PermanentieConflict => c !== null)
    .filter((c) => !dismissedConflictKeys.includes(c.date + '-' + c.memberId));

  const modalPermAssignment = permModalDate
    ? getPermanentieForDate(permModalDate, rotations, overrides)
    : null;
  const modalOriginalMember = modalPermAssignment
    ? teamMembersState.find((m) => String(m.id) === String(modalPermAssignment.originalMemberId))
    : null;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {notification && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-950 text-white text-xs font-semibold px-4 py-3 rounded-xl shadow-xl border border-slate-800">
          {notification}
        </div>
      )}

      <header className="h-16 bg-slate-950 text-white border-b border-slate-800 px-6 flex items-center shadow-sm shrink-0 z-40 justify-between">
        <div className="flex items-center gap-3.5">
          <TvhLogo className="h-8" />
          <div>
            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-[0.14em] leading-none">Weekplanner</p>
            <h1 className="text-base font-extrabold text-white tracking-tight mt-0.5">Task Canvas</h1>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <nav className="bg-slate-900 p-1 rounded-xl border border-slate-800 flex items-center">
            <button
              onClick={() => setActiveTab('dag')}
              className={
                'flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold uppercase rounded-lg transition cursor-pointer ' +
                (activeTab === 'dag' ? 'bg-[#E30613] text-white shadow-xs' : 'text-slate-300 hover:text-white')
              }
            >
              <CalendarDays className="w-4 h-4" />
              <span>Dag</span>
            </button>
            <button
              onClick={() => setActiveTab('week')}
              className={
                'flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold uppercase rounded-lg transition cursor-pointer ' +
                (activeTab === 'week' ? 'bg-[#E30613] text-white shadow-xs' : 'text-slate-300 hover:text-white')
              }
            >
              <CalendarRange className="w-4 h-4" />
              <span>Week</span>
            </button>
            <button
              onClick={() => setActiveTab('archive')}
              className={
                'flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold uppercase rounded-lg transition cursor-pointer ' +
                (activeTab === 'archive' ? 'bg-[#E30613] text-white shadow-xs' : 'text-slate-300 hover:text-white')
              }
            >
              <Archive className="w-4 h-4" />
              <span>Archief</span>
            </button>
            {session?.role === 'Superuser' && (
              <button
                onClick={() => setActiveTab('settings')}
                className={
                  'flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold uppercase rounded-lg transition cursor-pointer ' +
                  (activeTab === 'settings' ? 'bg-[#E30613] text-white shadow-xs' : 'text-slate-300 hover:text-white')
                }
              >
                <Settings className="w-4 h-4" />
                <span>Instellingen</span>
              </button>
            )}
          </nav>

          <button
            onClick={() => setConfirmLogoutOpen(true)}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            title="Afmelden"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {currentWeekConflicts.length > 0 && (
        <div className="bg-[#E30613] text-white px-6 py-2.5 shadow-md z-30">
          <div className="max-w-7xl mx-auto flex flex-col gap-2">
            {currentWeekConflicts.map((conf) => {
              const key = conf.date + '-' + conf.memberId;
              return (
                <div key={key} className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 font-semibold">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-200" />
                    <span>
                      <strong className="uppercase tracking-wide">
                        {conf.kind === 'FULL'
                          ? 'Permanentie-conflict deze week:'
                          : 'Mogelijk permanentie-conflict (halve dag):'}
                      </strong>{' '}
                      <strong>{conf.memberName}</strong> staat op permanentie op <strong>{conf.date}</strong> ({conf.startTime}–{conf.endTime}), maar staat geregistreerd als <em>{conf.leaveDescription}</em>.
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDate(conf.date);
                        setActiveTab('dag');
                        handleOpenPermanentieModal(conf.date);
                      }}
                      className="bg-slate-950 hover:bg-slate-800 text-white font-bold px-3 py-1.5 rounded-lg cursor-pointer transition-colors"
                    >
                      Nu overnemen / wisselen
                    </button>
                    <button
                      type="button"
                      onClick={() => setDismissedConflictKeys((prev) => [...prev, key])}
                      className="p-1 rounded hover:bg-red-800 text-red-100 cursor-pointer"
                      title="Melding tijdelijk verbergen"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <main className="flex-1 w-full px-6 py-6">
        {activeTab === 'dag' ? (
          <TeamPlanner
            tasks={tasks}
            wfhEntries={wfhEntries}
            permanentie={selectedDayPermanentie}
            permanentieConflict={selectedDayConflict}
            onOpenPermanentieModal={handleOpenPermanentieModal}
            onAddTask={handleAddTaskTrigger}
            onEditTask={handleEditTaskTrigger}
            selectedDate={selectedDate}
            setSelectedDate={setSelectedDate}
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            activeUsers={[]}
            teamMembers={teamMembersState}
          />
        ) : activeTab === 'week' ? (
          <WeekOverview
            tasks={tasks}
            teamMembers={teamMembersState}
            selectedDate={selectedDate}
            setSelectedDate={setSelectedDate}
            onEditTask={handleEditTaskTrigger}
            onAddTask={handleAddTaskTrigger}
          />
        ) : activeTab === 'analytics' ? (
          <PlannerCanvas tasks={tasks} teamMembers={teamMembersState} />
        ) : activeTab === 'archive' ? (
          <ArchiveScreen tasks={tasks} teamMembers={teamMembersState} onEditTask={handleEditTaskTrigger} />
        ) : session?.role === 'Superuser' ? (
          <TeamSettingsScreen
            teamMembers={teamMembersState}
            tasks={tasks}
            rotations={rotations}
            onRefreshMembers={fetchTeamMembers}
            onRefreshRotations={fetchRotations}
            onTriggerNotification={triggerNotification}
          />
        ) : (
          <div className="text-center mt-12">Geen toegang</div>
        )}
      </main>

      {isModalOpen && (
        <NieuweTaakModal
          onClose={() => setIsModalOpen(false)}
          onSave={handleSaveTask}
          onDelete={handleDeleteTask}
          editingTask={editingTask}
          defaultDate={selectedDate}
          defaultTime={defaultTaskTime}
          defaultMemberId={defaultTaskMemberId}
          teamMembers={teamMembersState}
          isSuperuser={session?.role === 'Superuser'}
          currentUserId={session?.memberId || ''}
          tasks={tasks}
        />
      )}

      {confirmLogoutOpen && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-slate-900">Afmelden</h3>
            <p className="text-xs text-slate-600">Weet u zeker dat u wilt afmelden uit de Weekplanner?</p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmLogoutOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Annuleren
              </button>
              <button
                type="button"
                onClick={handleConfirmLogout}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[#E30613] hover:bg-[#B8040F] text-white cursor-pointer"
              >
                Afmelden
              </button>
            </div>
          </div>
        </div>
      )}

      {permModalDate && modalPermAssignment && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-slate-950 text-white flex items-center justify-center">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Permanentie beheren</h3>
                  <p className="text-xs text-slate-500 font-medium">
                    {permModalDate} ({modalPermAssignment.startTime}–{modalPermAssignment.endTime})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPermModalDate(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
              Standaard ingepland volgens rotatie:{' '}
              <strong className="text-slate-900">{modalOriginalMember?.name || 'Onbekend'}</strong>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
                Wie vervult deze permanentie?
              </label>
              <select
                value={permSelectedMemberId}
                onChange={(e) => handlePermMemberSelectChange(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#E30613]"
              >
                {teamMembersState.map((m) => (
                  <option key={m.id} value={String(m.id)}>
                    {m.name} ({m.initials})
                    {String(m.id) === String(modalPermAssignment.originalMemberId) ? ' — Standaard' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
                Nota op het planbord
              </label>
              <input
                type="text"
                placeholder="Bijv. Permanentie overgenomen van ..."
                value={permNote}
                onChange={(e) => setPermNote(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-800 focus:outline-none focus:border-[#E30613]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              {modalPermAssignment.isOverridden && (
                <button
                  type="button"
                  onClick={() => handlePermMemberSelectChange(modalPermAssignment.originalMemberId)}
                  className="mr-auto text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Reset naar {modalOriginalMember?.name?.split(' ')[0]}
                </button>
              )}
              <button
                type="button"
                onClick={() => setPermModalDate(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Annuleren
              </button>
              <button
                type="button"
                onClick={handleSavePermanentieOverride}
                disabled={savingPerm}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-950 hover:bg-slate-800 text-white cursor-pointer shadow-sm"
              >
                {savingPerm ? 'Opslaan...' : 'Opslaan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
