// Local wall clock, also when the machine travels or resumes from sleep.
export const beachLight = hour => hour < 5 ? 'midnight' : hour < 9 ? 'sunrise'
    : hour < 17 ? 'beach' : hour < 19 ? 'sunset' : hour < 22 ? 'evening' : 'midnight'

