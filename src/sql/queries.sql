-- :name getUser :get
select * from users where id = $id

-- :name findUserByEmail :get
select * from users where email = $email

-- :name upsertUser :get
insert into users (id, email, google_name)
values ($id, $email, $google_name)
on conflict(id) do update set
  email = excluded.email,
  google_name = coalesce(excluded.google_name, users.google_name),
  updated_at = datetime('now')
returning *

-- :name setPreferredName :run
update users
set preferred_name = $preferred_name,
    updated_at = datetime('now')
where id = $id

-- :name setAdmin :changes
update users
set is_admin = $is_admin,
    updated_at = datetime('now')
where id = $id

-- :name insertPhoto :get
insert into photos (user_id, filename, dimensions)
values ($user_id, $filename, $dimensions)
returning *

-- :name getPhoto :get
select * from photos where id = $id

-- :name deletePhoto :changes
delete from photos where id = $id

-- :name listPhotosByUser :all
select p.*,
       (cp.photo_id is not null) as is_current
from photos p
left join current_photos cp
  on cp.user_id = p.user_id and cp.photo_id = p.id
where p.user_id = $user_id
order by p.taken_at desc

-- :name getCurrentPhoto :get
select * from current_photos where user_id = $user_id

-- :name setCurrentPhoto :run
insert into current_photos (user_id, photo_id)
values ($user_id, $photo_id)
on conflict(user_id) do update set
  photo_id = excluded.photo_id,
  set_at = datetime('now')

-- :name clearCurrentPhoto :changes
delete from current_photos where user_id = $user_id

-- :name insertDebugLog :run
insert into debug_logs (user_id, data) values ($user_id, $data)

-- :name listRecentDebugLogs :all
select dl.*, u.email, u.preferred_name, u.google_name
from debug_logs dl
left join users u on u.id = dl.user_id
order by dl.created_at desc
limit $limit

-- :name listAllUsersWithPhotoCounts :all
select u.*, count(p.id) as photo_count
from users u
left join photos p on p.user_id = u.id
group by u.id
order by u.created_at desc

-- :name listAllPhotos :all
select p.*,
       u.email,
       u.preferred_name,
       (cp.photo_id is not null) as is_current
from photos p
join users u on u.id = p.user_id
left join current_photos cp
  on cp.user_id = p.user_id and cp.photo_id = p.id
order by p.taken_at desc
