import { useState, useEffect, FormEvent } from 'react';
import { TeamMember, Task } from '../types';
import {
  PermanentieRotation,
  getBasePermanentieMemberId,
  getFirstWeekdayOnOrAfter,
  toIsoDateStr
} from '../permanentie';
import { supabase } from '../supabase';
import {
  Users,
  UserPlus,
  Trash2,
  ShieldAlert,
  Sparkles,
  Check,
  Mail,
  Shield,
  ArrowUp,
  ArrowDown,
  Plus,
  X,
  Calendar
} from 'lucide-react';

interface TeamSettingsScreenProps {
  teamMembers: TeamMember[];
  tasks: Task[];
  rotations: PermanentieRotation[];
  onRefreshMembers: () => void;
  onRefreshRotations: () => void;
  onTriggerNotification: (msg: string) => void;
}

const PRESET_COLORS = [
  { label: 'Brilliant Indigo', value: 'bg-indigo-500 hover:bg-indigo-600' },
  { label: 'Fresh Emerald', value: 'bg-emerald-500 hover:bg-emerald-600' },
  { label: 'Vibrant Pink', value: 'bg-pink-500 hover:bg-pink-600' },
  { label: 'Golden Amber', value: 'bg-amber-500 hover:bg-amber-600' },
  { label: 'Sky Blue', value: 'bg-sky-500 hover:bg-sky-600' },
  { label: 'Radiant Rose', value: 'bg-rose-500 hover:bg-rose-600' },
  { label: 'Classic Teal', value: 'bg-teal-500 hover:bg-teal-600' },
  { label: 'Deep Purple', value: 'bg-purple-500 hover:bg-purple-600' },
  { label: 'Ocean Blue', value: 'bg-blue-500 hover:bg-blue-600' },
  { label: 'Warm Orange', value: 'bg-orange-500 hover:bg-orange-600' },
  { label: 'Neon Cyan', value: 'bg-cyan-500 hover:bg-cyan-600' }
];

export default function TeamSettingsScreen({
  teamMembers,
  tasks,
  rotations,
  onRefreshMembers,
  onRefreshRotations,
  onTriggerNotification,
}: TeamSettingsScreenProps) {
  const [name, setName] = useState('');
  const [initials, setInitials] = useState('');
  const [email, setEmail] = useState('');
  const [roleLabel, setRoleLabel] = useState('');
  const [selectedColor, setSelectedColor] = useState(PRESET_COLORS[0].value);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // State voor Permanentie-rotatie editor
  const todayIso = toIsoDateStr(new Date());
  const [effectiveFrom, setEffectiveFrom] = useState<string>(todayIso);
  const [rotationMemberIds, setRotationMemberIds] = useState<string[]>([]);
  const [anchorMemberId, setAnchorMemberId] = useState<string>('');
  const [rotationNote, setRotationNote] = useState<string>('');
  const [savingRotation, setSavingRotation] = useState<boolean>(false);

  // Laad huidige actieve rotatie in de editor
  useEffect(() => {
    if (rotations.length === 0) return;
    const sorted = [...rotations].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    let current = sorted[0];
    for (const r of sorted) {
      if (r.effectiveFrom <= todayIso) current = r;
    }
    setRotationMemberIds(current.memberIds.map(String));
    const suggestedAnchor = getBasePermanentieMemberId(getFirstWeekdayOnOrAfter(effectiveFrom), rotations);
    setAnchorMemberId(suggestedAnchor || current.anchorMemberId || current.memberIds[0] || '');
  }, [rotations]);

  // Update voorgestelde starter wanneer de ingangsdatum verandert
  const handleEffectiveDateChange = (newDate: string) => {
    setEffectiveFrom(newDate);
    if (rotations.length > 0 && newDate) {
      const firstWeekday = getFirstWeekdayOnOrAfter(newDate);
      const suggested = getBasePermanentieMemberId(firstWeekday, rotations);
      if (suggested && rotationMemberIds.includes(suggested)) {
        setAnchorMemberId(suggested);
      }
    }
  };

  const moveInRotation = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= rotationMemberIds.length) return;
    const copy = [...rotationMemberIds];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    setRotationMemberIds(copy);
  };

  const removeFromRotation = (memberId: string) => {
    const updated = rotationMemberIds.filter((id) => id !== String(memberId));
    setRotationMemberIds(updated);
    if (anchorMemberId === String(memberId)) {
      setAnchorMemberId(updated[0] || '');
    }
  };

  const addToRotation = (memberId: string) => {
    if (rotationMemberIds.includes(String(memberId))) return;
    const updated = [...rotationMemberIds, String(memberId)];
    setRotationMemberIds(updated);
    if (!anchorMemberId) setAnchorMemberId(String(memberId));
  };

  const handleLoadPeriodIntoEditor = (r: PermanentieRotation) => {
    setEffectiveFrom(r.effectiveFrom);
    setRotationMemberIds(r.memberIds.map(String));
    setAnchorMemberId(String(r.anchorMemberId));
    setRotationNote(r.note || '');
  };

  const handleDeleteRotationPeriod = async (r: PermanentieRotation) => {
    if (rotations.length <= 1) {
      alert('Er moet altijd minstens één basisrotatie blijven bestaan.');
      return;
    }
    if (!window.confirm(`Rotatieperiode vanaf ${r.effectiveFrom} verwijderen?`)) return;
    const { error: delErr } = await supabase
      .from('permanentie_rotations')
      .delete()
      .eq('id', r.id);
    if (delErr) {
      alert(`Fout bij verwijderen rotatie: ${delErr.message}`);
    } else {
      onRefreshRotations();
      onTriggerNotification(`🗑️ Rotatieperiode vanaf ${r.effectiveFrom} verwijderd.`);
    }
  };

  const handleSaveRotation = async () => {
    if (!effectiveFrom) return alert('Kies een ingangsdatum.');
    if (rotationMemberIds.length === 0) return alert('Voeg minstens één teamlid toe aan de permanentie.');
    const validAnchor = rotationMemberIds.includes(anchorMemberId) ? anchorMemberId : rotationMemberIds[0];

    setSavingRotation(true);
    try {
      const { error: upErr } = await supabase
        .from('permanentie_rotations')
        .upsert(
          {
            effective_from: effectiveFrom,
            member_ids: rotationMemberIds,
            anchor_member_id: validAnchor,
            note: rotationNote.trim() || `Bijgewerkt voor ${rotationMemberIds.length} leden`,
            created_by: 'Superuser'
          },
          { onConflict: 'effective_from' }
        );

      if (upErr) {
        alert(`Fout bij opslaan van permanentie-volgorde: ${upErr.message}`);
      } else {
        onRefreshRotations();
        onTriggerNotification(`🛡️ Permanentie-volgorde vanaf ${effectiveFrom} opgeslagen!`);
      }
    } finally {
      setSavingRotation(false);
    }
  };

  const handleNameChange = (val: string) => {
    setName(val);
    const parts = val.trim().split(/\s+/);
    if (parts.length > 0 && parts[0] !== '') {
      let suggestedValue = '';
      if (parts.length === 1) {
        suggestedValue = parts[0].substring(0, 3).toUpperCase();
      } else {
        suggestedValue = (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
      }
      setInitials(suggestedValue);
    } else {
      setInitials('');
    }
  };

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmedName = name.trim();
    const trimmedInitials = initials.trim().toUpperCase();
    const trimmedEmail = email.trim().toLowerCase();

    if (!trimmedName) return setError('Naam is verplicht.');
    if (!trimmedInitials) return setError('Initialen zijn verplicht.');
    if (!trimmedEmail) return setError('E-mailadres is verplicht voor Google-inlog authenticatie.');

    if (teamMembers.some((m) => m.initials === trimmedInitials)) {
      return setError(`Er bestaat al een teamlid met initialen "${trimmedInitials}".`);
    }
    if (teamMembers.some((m) => (m as any).email?.toLowerCase() === trimmedEmail)) {
      return setError(`Dit e-mailadres (${trimmedEmail}) is al gekoppeld aan een ander teamlid.`);
    }

    setSubmitting(true);
    const id = (Math.max(0, ...teamMembers.map((m) => Number(m.id) || 0)) + 1).toString();

    const newMember: any = {
      id,
      name: trimmedName,
      initials: trimmedInitials,
      color: selectedColor,
      email: trimmedEmail,
      role_label: roleLabel.trim() || null
    };

    try {
      const { error: dbErr } = await supabase.from('team_members').insert(newMember);
      if (dbErr) {
        setError(`Fout bij toevoegen: ${dbErr.message}`);
      } else {
        setName('');
        setInitials('');
        setEmail('');
        setRoleLabel('');
        setSelectedColor(PRESET_COLORS[Math.floor(Math.random() * PRESET_COLORS.length)].value);
        onRefreshMembers();
        onTriggerNotification(`🚀 "${trimmedName}" is toegevoegd (nog niet ingeschakeld voor permanentie).`);
      }
    } catch (err: any) {
      setError(`Netwerkfout: ${err.message || err}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteMember = async (memberId: string) => {
    const member = teamMembers.find((m) => String(m.id) === String(memberId));
    if (!member) return;

    const memberTasksCount = tasks.filter((t) => String(t.teamMemberId) === String(memberId)).length;
    const taskCountWarning = memberTasksCount > 0
      ? `\n\n⚠️ LET OP: Dit teamlid heeft momenteel ${memberTasksCount} taak/taken toegewezen.`
      : '';

    const confirmed = window.confirm(
      `Weet u zeker dat u "${member.name}" (${member.initials}) wilt verwijderen?${taskCountWarning}\n\nTip: Vergeet niet hieronder ook de Permanentie-volgorde vanaf de vertrekdatum bij te werken als deze persoon meedraaide.`
    );
    if (!confirmed) return;

    const { error: dbErr } = await supabase.from('team_members').delete().eq('id', memberId);
    if (dbErr) {
      onTriggerNotification(`🛑 Fout bij verwijderen: ${dbErr.message}`);
    } else {
      onRefreshMembers();
      onTriggerNotification(`🗑️ "${member.name}" is verwijderd.`);
    }
  };

  const getTaskCount = (memberId: string) => {
    return tasks.filter((t) => String(t.teamMemberId) === String(memberId)).length;
  };

  const membersNotInRotation = teamMembers.filter(
    (m) => !rotationMemberIds.includes(String(m.id))
  );

  return (
    <div id="settings-screen-container" className="space-y-8 max-w-7xl mx-auto font-sans">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Panel: Nieuw lid toevoegen */}
        <div id="add-member-panel" className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm h-fit">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100 flex-shrink-0">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-800 tracking-tight">Nieuw Teamlid</h2>
              <p className="text-xs text-slate-400 font-medium">Toegang verlenen via TVH-mail</p>
            </div>
          </div>

          {error && (
            <div className="mb-4 p-3.5 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-semibold">
              ⚠️ {error}
            </div>
          )}

          <form onSubmit={handleAddMember} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block">Volledige Naam</label>
              <input
                type="text"
                placeholder="Bijv. Jan Peeters"
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 text-slate-800 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-blue-500 font-medium"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block">Initialen (ID)</label>
                <input
                  type="text"
                  maxLength={4}
                  placeholder="Bijv. JP"
                  value={initials}
                  onChange={(e) => setInitials(e.target.value.toUpperCase())}
                  className="w-full bg-slate-50 border border-slate-200 text-slate-800 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 font-mono font-bold"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block">Rol (optioneel)</label>
                <input
                  type="text"
                  placeholder="Bijv. Teammanager"
                  value={roleLabel}
                  onChange={(e) => setRoleLabel(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 text-slate-800 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 font-medium"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Mail className="w-3.5 h-3.5 text-slate-400" /> TVH E-mailadres
              </label>
              <input
                type="email"
                placeholder="jan.peeters@tvh.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 text-slate-800 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-blue-500 font-medium"
                required
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block">Kleur & Thema</label>
              <div className="grid grid-cols-6 gap-2">
                {PRESET_COLORS.map((clr) => (
                  <button
                    key={clr.value}
                    type="button"
                    onClick={() => setSelectedColor(clr.value)}
                    title={clr.label}
                    className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer border ${clr.value.split(' ')[0]} ${
                      selectedColor === clr.value
                        ? 'ring-2 ring-blue-500 scale-110 border-white shadow-md'
                        : 'border-transparent'
                    }`}
                  >
                    {selectedColor === clr.value && <Check className="w-4 h-4 text-white" />}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white font-bold py-2.5 px-4 rounded-xl shadow-sm transition-all cursor-pointer text-sm"
            >
              {submitting ? 'Bezig...' : 'Teamlid Toevoegen'}
            </button>
          </form>
        </div>

        {/* Tabel: Teamleden Overzicht */}
        <div id="members-list-panel" className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm lg:col-span-2">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 flex-shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-800 tracking-tight">Teamleden ({teamMembers.length})</h2>
              <p className="text-xs text-slate-400 font-medium">Beheer wie toegang heeft tot het portaal</p>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-400 uppercase tracking-wider text-[10px] font-bold">
                  <th className="py-3 px-4">Lid</th>
                  <th className="py-3 px-4">E-mailadres</th>
                  <th className="py-3 px-4 text-center">Open taken</th>
                  <th className="py-3 px-4 text-right">Acties</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {teamMembers.map((member) => {
                  const count = getTaskCount(member.id);
                  const rLabel = (member as any).role_label;
                  return (
                    <tr key={member.id} className="hover:bg-slate-50 transition-colors text-slate-700 text-sm">
                      <td className="py-3 px-4 flex items-center gap-3">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold text-white shadow-sm flex-shrink-0 ${(member.color || 'bg-blue-600').split(' ')[0]}`}>
                          {member.initials}
                        </div>
                        <div>
                          <span className="font-semibold text-slate-800 block leading-tight">{member.name}</span>
                          {rLabel && (
                            <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 bg-indigo-50 border border-indigo-100 px-1.5 py-0.5 rounded mt-0.5 inline-block">
                              {rLabel}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-500 text-xs">
                        {(member as any).email || <span className="text-slate-300 italic">Geen mail ingevuld</span>}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                          count > 0 ? 'bg-blue-50 text-blue-600 border border-blue-100' : 'bg-slate-100 text-slate-400'
                        }`}>
                          {count} {count === 1 ? 'taak' : 'taken'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => handleDeleteMember(member.id)}
                          className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all cursor-pointer inline-flex items-center"
                          title="Verwijder dit teamlid"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {teamMembers.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-12 text-center text-slate-400 font-medium">
                      <ShieldAlert className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                      Geen teamleden gevonden.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="mt-5 flex gap-3 p-4 bg-amber-50/50 border border-amber-200/60 rounded-xl text-amber-800 text-xs leading-relaxed">
            <Sparkles className="w-5 h-5 flex-shrink-0 text-amber-500 mt-0.5" />
            <div>
              <span className="font-bold">Nieuwe collega inwerken?</span> Een nieuw toegevoegd teamlid verschijnt direct op het planbord voor opleiding en gewone taken, maar draait pas mee in de permanentie zodra je hem of haar hieronder toevoegt vanaf een gekozen ingangsdatum.
            </div>
          </div>
        </div>
      </div>

      {/* NIEUW PANEEL: PERMANENTIE-ROTATIE BEHEER */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-950 text-white flex items-center justify-center flex-shrink-0">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-800 tracking-tight">Permanentie-volgorde & Rotatiebeheer</h2>
              <p className="text-xs text-slate-500 font-medium">
                Ma–Do 16:00–17:00 • Vr 16:00–16:30 • Wijzigingen gelden vanaf de gekozen ingangsdatum (verleden verspringt nooit)
              </p>
            </div>
          </div>

          {/* Bestaande periodes snel aanklikken */}
          <div className="flex flex-wrap items-center gap-2">
            {rotations
              .slice()
              .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
              .map((r) => (
                <div
                  key={r.id}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-all ${
                    effectiveFrom === r.effectiveFrom
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                  onClick={() => handleLoadPeriodIntoEditor(r)}
                  title={r.note || ''}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Vanaf {r.effectiveFrom} ({r.memberIds.length}p)</span>
                  {rotations.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteRotationPeriod(r);
                      }}
                      className="ml-1 opacity-60 hover:opacity-100"
                      title="Verwijder deze toekomstige/aparte periode"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Kolom 1: Actieve rotatie-volgorde */}
          <div className="lg:col-span-2 space-y-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
              Volgorde in deze rotatie ({rotationMemberIds.length} personen)
            </h3>
            <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
              {rotationMemberIds.map((id, idx) => {
                const m = teamMembers.find((tm) => String(tm.id) === String(id));
                return (
                  <div key={id} className="flex items-center justify-between px-4 py-2.5 bg-white hover:bg-slate-50 text-sm">
                    <div className="flex items-center gap-3">
                      <span className="w-6 text-xs font-mono font-bold text-slate-400">{idx + 1}.</span>
                      <div className={`w-7 h-7 rounded-md text-white text-[11px] font-bold flex items-center justify-center ${(m?.color || 'bg-slate-600').split(' ')[0]}`}>
                        {m?.initials || '?'}
                      </div>
                      <span className="font-semibold text-slate-800">{m?.name || `ID ${id}`}</span>
                      {anchorMemberId === String(id) && (
                        <span className="text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full">
                          Start op {getFirstWeekdayOnOrAfter(effectiveFrom)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveInRotation(idx, -1)}
                        disabled={idx === 0}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-25 cursor-pointer"
                        title="Omhoog"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveInRotation(idx, 1)}
                        disabled={idx === rotationMemberIds.length - 1}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-25 cursor-pointer"
                        title="Omlaag"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeFromRotation(id)}
                        className="ml-2 px-2.5 py-1 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        Uit rotatie
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Kolom 2: Niet in rotatie + Opslaan vanaf datum */}
          <div className="space-y-5">
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 mb-2">
                Niet in permanentie ({membersNotInRotation.length})
              </h3>
              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 bg-slate-50/50">
                {membersNotInRotation.length === 0 ? (
                  <p className="p-3 text-xs text-slate-400 italic">Alle teamleden zitten in deze rotatie.</p>
                ) : (
                  membersNotInRotation.map((m) => (
                    <div key={m.id} className="flex items-center justify-between px-3 py-2 text-xs">
                      <span className="font-semibold text-slate-700">{m.name} ({m.initials})</span>
                      <button
                        type="button"
                        onClick={() => addToRotation(String(m.id))}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer"
                      >
                        <Plus className="w-3 h-3" /> Toevoegen
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                  Ingangsdatum nieuwe volgorde
                </label>
                <input
                  type="date"
                  value={effectiveFrom}
                  onChange={(e) => handleEffectiveDateChange(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm font-semibold text-slate-800"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                  Wie heeft permanentie op {getFirstWeekdayOnOrAfter(effectiveFrom)}?
                </label>
                <select
                  value={anchorMemberId}
                  onChange={(e) => setAnchorMemberId(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm font-semibold text-slate-800"
                >
                  {rotationMemberIds.map((id) => {
                    const m = teamMembers.find((tm) => String(tm.id) === String(id));
                    return (
                      <option key={id} value={String(id)}>
                        {m?.name || `ID ${id}`}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                  Korte notitie (optioneel)
                </label>
                <input
                  type="text"
                  placeholder="Bijv. Nieuwe collega ingewerkt"
                  value={rotationNote}
                  onChange={(e) => setRotationNote(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-medium text-slate-800"
                />
              </div>

              <button
                type="button"
                onClick={handleSaveRotation}
                disabled={savingRotation}
                className="w-full bg-slate-950 hover:bg-slate-800 text-white font-bold py-2.5 px-4 rounded-xl text-sm cursor-pointer transition-all shadow-sm"
              >
                {savingRotation ? 'Opslaan...' : `Rotatie opslaan vanaf ${effectiveFrom}`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
